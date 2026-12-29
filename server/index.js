import express from "express";
import pg from "pg";
import { fileURLToPath } from "node:url";

const app = express();
const pool = new pg.Pool({ connectionTimeoutMillis: 5000 });
pool.on("error", (error) => {
  console.error(
    "Unexpected database connection error:",
    error.code ?? error.name
  );
});

const distPath = fileURLToPath(new URL("../dist/", import.meta.url));
app.disable("x-powered-by");
app.use((_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "same-origin");
  next();
});
app.use("/api", (_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "16kb" }));

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && value.slice(0, 4) !== "0000";
}

function validatePayment(request, response, next) {
  const payment = request.body ?? {};
  if (Array.isArray(payment) || typeof payment !== "object") return response.status(400).json({ message: "Solicitud inválida." });

  const textFields = [
    payment.supplier_name,
    payment.description,
    payment.customer_name,
    payment.buyer_name,
  ];

  if (textFields.some((value) => typeof value !== "string" || !value.trim() || value.length > 2000)) {
    return response.status(400).json({
      message: "Completa proveedor, descripción, cliente y comprador.",
    });
  }

  const amount = payment.amount_usd;
  const quotedRate = payment.quoted_exchange_rate;
  const purchasedRate = payment.purchased_exchange_rate ?? null;
  const status = payment.status ?? "pending";
  const dueDate = payment.due_date || null;

  const isAmount = typeof amount === "string"
    && /^\d{1,12}(\.\d{1,2})?$/.test(amount)
    && Number(amount) > 0;

  const isRate = (value) => typeof value === "string"
    && /^\d{1,6}(\.\d{1,4})?$/.test(value)
    && Number(value) > 0;

  if (!isAmount || !isRate(quotedRate) || (purchasedRate !== null && !isRate(purchasedRate))) {
    return response.status(400).json({
      message: "Revisa el importe y los tipos de cambio.",
    });
  }

  if (!["pending", "paid", "paid_in_advance"].includes(status)) {
    return response.status(400).json({ message: "El estatus no es válido." });
  }

  if (status !== "pending" && purchasedRate === null) {
    return response.status(400).json({
      message: "Captura el tipo de cambio comprado para marcar el pago como pagado.",
    });
  }

  if (dueDate !== null && (typeof dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate))) {
    return response.status(400).json({ message: "Usa una fecha en formato AAAA-MM-DD." });
  }

  const requestDate = payment.request_date;
  if (!isDate(requestDate) || !isDate(dueDate)) {
    return response.status(400).json({ message: "Completa las fechas de solicitud y vencimiento con fechas válidas." });
  }
  const aspelOrder = typeof payment.aspel_order === "string"
    ? payment.aspel_order.trim()
    : "";

  if (!/^[A-Za-z0-9]{1,50}$/.test(aspelOrder)) {
    return response.status(400).json({
      message: "Captura el número de factura Aspel con letras y números, hasta 50 caracteres.",
    });
  }

response.locals.values = [
  ...textFields.map((value) =>
  value.trim().toLocaleUpperCase("es-MX")
),
  amount,
  quotedRate,
  purchasedRate,
  status,
  dueDate,
  requestDate,
  aspelOrder,
];
  next();
}

function validateTarget(request, response, next) {
  const id = Number(request.params.id);
  const version = request.body?.version;
  if (!/^[1-9]\d*$/.test(request.params.id) || !Number.isSafeInteger(id) || id > 2147483647 || !Number.isInteger(version) || version < 1) {
    return response.status(400).json({ message: "No pudimos identificar la solicitud. Recarga la página e inténtalo nuevamente." });
  }
  next();
}

const fields = `id, supplier_name, description, customer_name, buyer_name,
  amount_usd, quoted_exchange_rate, purchased_exchange_rate, status,
  to_char(due_date, 'YYYY-MM-DD') AS due_date,
  to_char(request_date, 'YYYY-MM-DD') AS request_date, version, aspel_order`;

app.get("/api/payments", async (_request, response) => {
  const { rows } = await pool.query(`SELECT ${fields} FROM public.payments ORDER BY id`);
  response.json(rows);
});

app.post("/api/payments", validatePayment, async (_request, response) => {
  const { rows } = await pool.query(
  `INSERT INTO public.payments (
    supplier_name, description, customer_name, buyer_name, amount_usd,
    quoted_exchange_rate, purchased_exchange_rate, status, due_date,
    request_date, aspel_order
  )
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
  RETURNING ${fields}`,
  response.locals.values
);
  response.status(201).json(rows[0]);
});

app.put("/api/payments/:id", validateTarget, validatePayment, async (request, response) => {
 const { rows } = await pool.query(
  `UPDATE public.payments SET
    supplier_name=$1,
    description=$2,
    customer_name=$3,
    buyer_name=$4,
    amount_usd=$5,
    quoted_exchange_rate=$6,
    purchased_exchange_rate=$7,
    status=$8,
    due_date=$9,
    request_date=$10,
    aspel_order=$11,
    version=version+1,
    updated_at=CURRENT_TIMESTAMP
  WHERE id=$12 AND version=$13
  RETURNING ${fields}`,
  [
    ...response.locals.values,
    request.params.id,
    request.body.version,
  ]
);
  if (!rows.length) return response.status(409).json({ message: "El pago cambió o fue eliminado. Recarga para ver la versión actual." });
  response.json(rows[0]);
});

app.delete("/api/payments/:id", validateTarget, async (request, response) => {
  const { rowCount } = await pool.query("DELETE FROM public.payments WHERE id=$1 AND version=$2", [request.params.id, request.body.version]);
  if (!rowCount) return response.status(409).json({ message: "El pago cambió o fue eliminado. Recarga antes de continuar." });
  response.status(204).end();
});

app.use("/api", (_request, response) => response.status(404).json({ message: "Ruta inexistente." }));
app.use(express.static(distPath, { index: "index.html" }));
app.use((error, _request, response, _next) => {
  if (error.type === "entity.parse.failed") return response.status(400).json({ message: "No pudimos leer la solicitud. Recarga la página e inténtalo nuevamente." });
  if (error.type === "entity.too.large") return response.status(413).json({ message: "Solicitud demasiado grande." });
  if (["22007", "22008", "23514", "22003"].includes(error.code)) return response.status(400).json({ message: "Revisa los campos obligatorios, fechas, importes y estatus." });
  console.error("Payment operation failed:", error.code ?? error.name);
  response.status(500).json({ message: "No pudimos completar la operación. Inténtalo nuevamente. Si continúa el problema, comunícate con soporte." });
});

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3001);

let server;
let shuttingDown = false;

async function start() {
  try {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Invalid PORT configuration.");
    }

    await pool.query(`
      SELECT ${fields}, updated_at
      FROM public.payments
      LIMIT 0
    `);

    server = app.listen(port, host, (error) => {
      if (error) {
        console.error(
          "Failed to start HTTP server:",
          error.code ?? error.name
        );

        process.exitCode = 1;
        void pool.end().catch(() => {
          console.error("Failed to close database connections.");
        });
        return;
      }

      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
      console.log(`Aplicación disponible en http://${host}:${port}`);
    });
  } catch (error) {
    console.error(
      "Application startup failed:",
      error.code ?? error.message
    );

    process.exitCode = 1;

    try {
      await pool.end();
    } catch {
      console.error("Failed to close database connections.");
    }
  }
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  server.close(() => {
    pool.end().catch(() => {
      console.error("Failed to close database connections.");
      process.exitCode = 1;
    });
  });
}

await start();
