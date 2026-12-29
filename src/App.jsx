import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./App.css";

const statusLabels = {
  pending: "Pendiente",
  paid: "Pagado",
  paid_in_advance: "Pagado por adelantado",
};

const emptyPaymentForm = {
  aspelOrder: "",
  supplierName: "",
  description: "",
  customerName: "",
  buyerName: "",
  amountUsd: "",
  quotedExchangeRate: "",
  purchasedExchangeRate: "",
  status: "pending",
  dueDate: "",
  requestDate: "",
};

const formatCurrency = (value, currency = "MXN") =>
  `${new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)} ${currency}`;

function calculateExchangeDifference(payment) {
  if (
    payment.amountUsd === "" ||
    payment.quotedExchangeRate === "" ||
    payment.purchasedExchangeRate === ""
  ) {
    return null;
  }

  return (
    Number(payment.amountUsd) *
    (Number(payment.quotedExchangeRate) - Number(payment.purchasedExchangeRate))
  );
}

function getResultClass(value) {
  if (value === null) return "";
  return value < 0 ? "negative" : "positive";
}

function mapPayment(row) {
  return {
    id: row.id, version: row.version,
    supplierName: row.supplier_name, description: row.description,
    customerName: row.customer_name, buyerName: row.buyer_name,
    amountUsd: row.amount_usd, quotedExchangeRate: row.quoted_exchange_rate,
    purchasedExchangeRate: row.purchased_exchange_rate ?? "",
    status: row.status, dueDate: row.due_date ?? "", requestDate: row.request_date ?? "", aspelOrder: row.aspel_order ?? ""
  };
}

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
}

async function requestPaymentResource(url, options, fallbackMessage) {
  const response = await fetch(url, options);
  const result = response.status === 204
    ? null
    : await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(`Payment request failed: HTTP ${response.status}`);
    error.userMessage = response.status < 500 && typeof result?.message === "string"
      ? result.message
      : fallbackMessage;
    throw error;
  }

  return result;
}

function getUserMessage(error, fallbackMessage) {
  return typeof error?.userMessage === "string"
    ? error.userMessage
    : fallbackMessage;
}

export default function App() {
  const [activeView, setActiveView] = useState("payments");
  const [logoAvailable, setLogoAvailable] = useState(true);
  const [payments, setPayments] = useState([]);
  const [paymentForm, setPaymentForm] = useState(null);
  const [editingPaymentId, setEditingPaymentId] = useState(null);
  const [paymentToDelete, setPaymentToDelete] = useState(null);
  const [loadingPayments, setLoadingPayments] = useState(true);
  const [paymentsError, setPaymentsError] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [deletingPayment, setDeletingPayment] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const tableRef = useRef(null);
  const [emptySpaceHeight, setEmptySpaceHeight] = useState(0);

  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table) return;

    function updateEmptySpace() {
      const headerHeight =
        table.querySelector("thead")?.getBoundingClientRect().height ?? 0;

      const footerHeight =
        table.querySelector("tfoot")?.getBoundingClientRect().height ?? 0;

      const rows = table.querySelectorAll(
        "tbody > tr:not(.spacer-row)"
      );

      const rowsHeight = Array.from(rows).reduce(
        (total, row) => total + row.getBoundingClientRect().height,
        0
      );

      const availableHeight = table.parentElement?.clientHeight ?? 500;
      const availableSpace = availableHeight - headerHeight - footerHeight - rowsHeight;

      setEmptySpaceHeight(Math.max(0, Math.floor(availableSpace)));
    }

    updateEmptySpace();

    const observer = new ResizeObserver(updateEmptySpace);
    observer.observe(table);
    if (table.parentElement) observer.observe(table.parentElement);

    return () => observer.disconnect();
  }, [payments, loadingPayments, paymentsError, activeView]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadPayments() {
      try {
        const rows = await requestPaymentResource(
          "/api/payments",
          { signal: controller.signal },
          "No pudimos cargar las solicitudes. Recarga la página. Si continúa el problema, comunícate con soporte."
        );
        if (!Array.isArray(rows)) throw new Error("Invalid payments response.");

        const loadedPayments = rows.map(mapPayment);

        if (controller.signal.aborted) return;

        setPayments(loadedPayments);
      } catch (error) {
        if (controller.signal.aborted) return;

        console.error("Failed to load payments:", error);
        setPaymentsError("No pudimos cargar las solicitudes. Recarga la página. Si continúa el problema, comunícate con soporte.");
      } finally {
        if (!controller.signal.aborted) setLoadingPayments(false);
      }
    }

    loadPayments();
    return () => controller.abort();
  }, []);



  function openPaymentForm(payment = null) {
    setSaveError("");
    setEditingPaymentId(payment?.id ?? null);
    setPaymentForm(payment ? { ...payment } : { ...emptyPaymentForm, requestDate: localToday() });
  }

  function closePaymentForm() {
    if (savingPayment) return;
    setPaymentForm(null);
    setEditingPaymentId(null);
  }

  function handleFieldChange(event) {
    const { name, value } = event.target;
    setPaymentForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function savePayment(event) {
    event.preventDefault();
    if (!paymentForm || savingPayment) return;

    const requiredTextFields = ["supplierName", "description", "customerName", "buyerName", "aspelOrder"];
    if (requiredTextFields.some((field) => !String(paymentForm[field] ?? "").trim())
      || !paymentForm.requestDate || !paymentForm.dueDate) {
      setSaveError("Completa todos los campos obligatorios, incluidos el número de factura Aspel y la fecha de vencimiento.");
      return;
    }

    const draft = { ...paymentForm };
    const payment = {
      supplier_name: draft.supplierName.trim(),
      description: draft.description.trim(),
      customer_name: draft.customerName.trim(),
      buyer_name: draft.buyerName.trim(),
      amount_usd: draft.amountUsd,
      quoted_exchange_rate: draft.quotedExchangeRate,
      purchased_exchange_rate: draft.purchasedExchangeRate || null,
      status: draft.status,
      due_date: draft.dueDate || null,
      request_date: draft.requestDate,
      version: draft.version,
      aspel_order: draft.aspelOrder.trim(),
    };

    setSaveError("");
    setSavingPayment(true);

    try {
      const result = await requestPaymentResource(
        editingPaymentId === null ? "/api/payments" : `/api/payments/${editingPaymentId}`,
        {
          method: editingPaymentId === null ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payment),
        },
        "No pudimos confirmar el guardado. Recarga la página para comprobar si se registró antes de intentarlo nuevamente."
      );

      if (!Number.isInteger(result?.id)) {
        throw new Error("Invalid saved payment response.");
      }

      const savedPayment = mapPayment(result);
      setPayments((currentPayments) => editingPaymentId === null
        ? [...currentPayments, savedPayment]
        : currentPayments.map((item) => item.id === savedPayment.id ? savedPayment : item));
      setPaymentForm(null);
      setEditingPaymentId(null);
    } catch (error) {
      console.error("Failed to save payment:", error);
      setSaveError(getUserMessage(error,
        "No pudimos confirmar el guardado. Recarga la página para comprobar si se registró antes de intentarlo nuevamente."
      ));
    } finally {
      setSavingPayment(false);
    }
  }

  async function confirmDeletion() {
    if (!paymentToDelete || deletingPayment) return;
    setDeletingPayment(true);
    setDeleteError("");
    try {
      await requestPaymentResource(`/api/payments/${paymentToDelete.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: paymentToDelete.version }),
      }, "No pudimos confirmar la eliminación. Recarga la página para revisar el registro antes de intentarlo nuevamente.");
      setPayments((items) => items.filter((item) => item.id !== paymentToDelete.id));
      setPaymentToDelete(null);
    } catch (error) {
      console.error("Failed to delete payment:", error);
      setDeleteError(getUserMessage(error,
        "No pudimos confirmar la eliminación. Recarga la página para revisar el registro antes de intentarlo nuevamente."
      ));
    }
    finally { setDeletingPayment(false); }
  }

  function handleModalKeyDown(event, close) {
    if (event.key === "Escape") close();

    if (event.key === "Tab") {
      const elements = event.currentTarget.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled)"
      );
      if (!elements.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === last
      ) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  const totalUsd = payments.reduce(
    (total, payment) => total + Number(payment.amountUsd),
    0
  );

  const totalExchangeDifference = payments.reduce(
    (total, payment) => total + (calculateExchangeDifference(payment) ?? 0),
    0
  );

  const hasExchangeDifferences = payments.some(
    (payment) => calculateExchangeDifference(payment) !== null
  );

  const formExchangeDifference = paymentForm
    ? calculateExchangeDifference(paymentForm)
    : null;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Ir al contenido</a>
      <aside className="sidebar" aria-label="Panel principal">
        <div className="company-brand">
          {logoAvailable ? (
            <img className="company-logo" src="/company-logo.png" alt="Logotipo de la empresa"
              onError={() => setLogoAvailable(false)} />
          ) : <span className="company-name">VALCER</span>}
          <span className="brand-caption">   Impulse versión 2.0 - fase de prueba </span>
        
        </div>
        <p className="navigation-label">Navegación</p>
        <nav aria-label="Navegación principal">
          <button
          type="button"
          className="nav-item"
          aria-current="page"
          onClick={() => setActiveView("payments")}
        >
          <span className="nav-symbol" aria-hidden="true">01</span>
          Compra de dólares
        </button>
        </nav>
        
      </aside>
      <main id="main-content" className="page">
      <header className="page-header">
        <div>
          <h1>Compra de dólares</h1>
          <p className="page-subtitle">{activeView === "payments" ? "Consulta y administra las solicitudes de compra de dólares." : "Accede a los módulos disponibles de la empresa."}</p>
        </div>

        {activeView === "payments" && (
          <button type="button" onClick={() => openPaymentForm()} disabled={loadingPayments || Boolean(paymentsError)}>
            + Agregar pago
          </button>
        )}
      </header>

      {activeView === "overview" && (
        <section className="overview" aria-label="Resumen general">
          {loadingPayments ? <p role="status">Cargando información…</p> : paymentsError ? <p role="alert">{paymentsError}</p> : (
            <div className="summary-grid">
              <article className="summary-card"><span>Solicitudes</span><strong>{payments.length}</strong></article>
              <article className="summary-card"><span>Pendientes</span><strong>{payments.filter((payment) => payment.status === "pending").length}</strong></article>
              <article className="summary-card"><span>Importe registrado</span><strong>{formatCurrency(totalUsd, "USD")}</strong></article>
            </div>
          )}
          <h2>Módulos disponibles</h2>
          <article className="module-card">
            <div><span className="eyebrow">Compras</span><h3>Compras y pagos en dólares</h3>
              <p>Solicitudes, tipos de cambio, vencimientos y facturas Aspel.</p></div>
            <button type="button" onClick={() => setActiveView("payments")}>Abrir módulo →</button>
          </article>
        </section>
      )}

      {activeView === "payments" && (
      <section className="panel" aria-label="Solicitudes de compra y pagos">
        <div className="table-container">
          <table ref={tableRef}>
            <thead>
              <tr>
                <th>ID</th>
                <th>Proveedor / descripción</th>
                <th>Cliente</th>
                <th>Comprador</th>
                <th>
                  Importe neto
                  <br />
                  costo venta (USD)
                </th>
                <th>
                  TC cotizado
                
                </th>
                <th>
                  TC comprado
                  
                </th>
                <th>
                  Ganancia / pérdida
                  <br />
                  cambiaria (MXN)
                </th>
                <th>Estatus</th>
                <th>Fecha de solicitud</th>
                <th>Número de factura Aspel</th>
                <th>Vencimiento</th>
                <th>Acciones</th>
              </tr>
            </thead>

         
            <tbody>
              {loadingPayments || paymentsError || payments.length === 0 ? (
                <tr>
                  <td colSpan="13" className="empty-state" role={paymentsError ? "alert" : undefined}>
                    {loadingPayments
                      ? "Cargando pagos…"
                      : paymentsError || "Aún no hay pagos. Agrega el primero para comenzar."}
                  </td>
                  
                  
                </tr>
              ) : (
                payments.map((payment) => {
                  const exchangeDifference = calculateExchangeDifference(payment);

                  return (
                    <tr key={payment.id} className={`payment-row status-${payment.status}`}>
                      <td>{payment.id}</td>

                      <td>
                        <strong>{payment.supplierName}</strong>
                        <span className="description">
                          {payment.description}
                        </span>
                      </td>

                      <td>{payment.customerName}</td>
                      <td>{payment.buyerName}</td>

                      <td className="numeric">
                        {formatCurrency(Number(payment.amountUsd), "USD")}
                      </td>

                      <td className="numeric">
                        {formatCurrency(Number(payment.quotedExchangeRate))}
                      </td>

                      <td className="numeric">
                        {payment.purchasedExchangeRate === ""
                          ? "—"
                          : formatCurrency(Number(payment.purchasedExchangeRate))}
                      </td>

                      <td
                        className={`numeric ${getResultClass(exchangeDifference)}`}
                      >
                        {exchangeDifference === null ? "—" : formatCurrency(exchangeDifference)}
                      </td>

                      <td>
                        <span
                          className="status-badge"
                        >
                          {statusLabels[payment.status] ?? payment.status}
                        </span>
                      </td>

                      <td>{payment.requestDate ? payment.requestDate.split("-").reverse().join("/") : "—"}</td>
                      <td>{payment.aspelOrder || "—"}</td>
                      <td>
                        {payment.dueDate
                          ? payment.dueDate
                              .split("-")
                              .reverse()
                              .join("/")
                          : "—"}
                      </td>

                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="edit-button"
                            onClick={() => openPaymentForm(payment)}
                          >
                            Editar
                          </button>

                          <button
                            type="button"
                            className="delete-button"
                            onClick={() => { setDeleteError(""); setPaymentToDelete(payment); }}
                            title={`Eliminar registro ${payment.id}`}
                            aria-label={`Eliminar registro ${payment.id}`}
                          >
                            <svg
                              width="17"
                              height="17"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M3 6h18" />
                              <path d="M9 6V4h6v2" />
                              <path d="M5 6l1 14h12l1-14" />
                              <path d="M10 10v6M14 10v6" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}

              <tr className="spacer-row" aria-hidden="true">
                <td
                  colSpan="13"
                  style={{ height: `${emptySpaceHeight}px` }}
                ></td>
              </tr>

            </tbody>

            <tfoot>
              <tr>
                <td colSpan="4">
                  Totales · {payments.length} registros
                </td>

                <td className="numeric">
                  {formatCurrency(totalUsd, "USD")}
                </td>

                <td colSpan="2"></td>

                <td
                  className={`numeric ${
                  hasExchangeDifferences
                    ? getResultClass(totalExchangeDifference)
                    : ""
                }`}
                >
                  {hasExchangeDifferences ? formatCurrency(totalExchangeDifference) : "—"}
                </td>

                <td colSpan="5"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      )}

      {paymentForm && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-form-title"
            onKeyDown={(event) =>
              handleModalKeyDown(event, closePaymentForm)
            }
          >
            <div className="modal-header">
              <h2 id="payment-form-title">
                {editingPaymentId !== null
                  ? `Editar pago #${editingPaymentId}`
                  : "Agregar pago"}
              </h2>

              <button
                type="button"
                className="edit-button"
                onClick={closePaymentForm}
                aria-label="Cerrar formulario"
              >
                ✕
              </button>
            </div>

            <p className="form-guidance">Todos los campos son obligatorios. El tipo de cambio comprado puede quedar vacío mientras la solicitud esté pendiente.</p>
            <form onSubmit={savePayment}>
              <div className="form-fields">
                <label>Fecha de solicitud
                  <input type="date" name="requestDate" value={paymentForm.requestDate}
                    onChange={handleFieldChange} required />
                </label>
                <label> Número de factura Aspel
                <input
                  type="text"
                  name="aspelOrder"
                  value={paymentForm.aspelOrder}
                  onChange={handleFieldChange}
                  required
                  maxLength={50}
                  pattern="[A-Za-z0-9]{1,50}"
                  title="Usa únicamente letras y números, hasta 50 caracteres."
                 
                />
               </label>
                <label>
                  Proveedor
                  <input
                    name="supplierName"
                    maxLength={2000}
                    value={paymentForm.supplierName}
                    onChange={handleFieldChange}
                    autoFocus
                    required
                  />
                </label>

                <label>
                  Cliente
                  <input
                    name="customerName"
                    maxLength={2000}
                    value={paymentForm.customerName}
                    onChange={handleFieldChange}
                    required
                  />
                </label>

                <label className="full-width">
                  Descripción
                  <input
                    name="description"
                    maxLength={2000}
                    value={paymentForm.description}
                    onChange={handleFieldChange}
                    required
                  />
                </label>

                <label>
                  Comprador
                  <input
                    name="buyerName"
                    maxLength={2000}
                    value={paymentForm.buyerName}
                    onChange={handleFieldChange}
                    required
                  />
                </label>

                <label>
                  Importe neto costo venta (USD)
                  <input
                    type="number"
                    name="amountUsd"
                    min="0.01"
                    step="0.01"
                    value={paymentForm.amountUsd}
                    onChange={handleFieldChange}
                    required
                  />
                </label>

                <label>
                  TC cotizado 
                  <input
                    type="number"
                    name="quotedExchangeRate"
                    min="0.0001"
                    step="0.0001"
                    placeholder="MXN"
                    value={paymentForm.quotedExchangeRate}
                    onChange={handleFieldChange}
                    required
                  />
                </label>

                <label>
                  TC comprado 
                  <input
                    type="number"
                    name="purchasedExchangeRate"
                    min="0.0001"
                    step="0.0001"
                    placeholder="Vacío si aún no se compra"
                    value={paymentForm.purchasedExchangeRate}
                    onChange={handleFieldChange}
                    required={paymentForm.status !== "pending"}
                  />
                </label>

                <label>
                  Estatus
                  <select
                    name="status"
                    value={paymentForm.status}
                    onChange={handleFieldChange}
                  >
                    <option value="pending">{statusLabels.pending}</option>
                    <option value="paid">{statusLabels.paid}</option>
                    <option value="paid_in_advance">{statusLabels.paid_in_advance}</option>
                  </select>
                </label>

                <label>
                  Vencimiento
                  <input
                    type="date"
                    name="dueDate"
                    value={paymentForm.dueDate}
                    onChange={handleFieldChange}
                    required
                  />
                </label>
              </div>

              <div className="exchange-result">
                <span>Ganancia / pérdida cambiaria (MXN)</span>
                <strong
                  className={getResultClass(formExchangeDifference)}
                >
                  {formExchangeDifference === null
                    ? "—"
                    : formatCurrency(formExchangeDifference)}
                </strong>
              </div>
               {saveError && <p role="alert">{saveError}</p>}
              <footer className="form-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={closePaymentForm}
                >
                  Cancelar
                </button>

                <button type="submit" disabled={savingPayment}>
                 {savingPayment ? "Guardando…" : "Guardar pago"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {paymentToDelete && (
        <div className="modal-backdrop">
          <section
            className="modal confirmation-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-payment-title"
            aria-describedby="delete-payment-description"
            onKeyDown={(event) =>
              handleModalKeyDown(event, () => { if (!deletingPayment) setPaymentToDelete(null); })
            }
          >
            <h2 id="delete-payment-title">¿Eliminar este pago?</h2>

            <p id="delete-payment-description">
              Se eliminará el registro{" "}
              <strong>#{paymentToDelete.id}</strong> de{" "}
              <strong>{paymentToDelete.supplierName}</strong>.
              {" "}Esta acción no se puede deshacer.
            </p>

            {deleteError && <p role="alert">{deleteError}</p>}
            <div className="form-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setPaymentToDelete(null)}
                disabled={deletingPayment}
                autoFocus
              >
                Cancelar
              </button>

              <button
                type="button"
                className="confirm-delete-button"
                onClick={confirmDeletion}
                disabled={deletingPayment}
              >
                Sí, eliminar
              </button>
            </div>
          </section>
        </div>
      )}
      </main>
    </div>
  );
}
