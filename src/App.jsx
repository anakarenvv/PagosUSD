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

function formatDate(value) {
  return value ? value.split("-").reverse().join("/") : "—";
}

function formatExchangeRate(value) {
  return value === "" || value === null || value === undefined
    ? "—"
    : `${new Intl.NumberFormat("es-MX", {
        minimumFractionDigits: 4,
        maximumFractionDigits: 4,
      }).format(Number(value))} MXN`;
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
  const [selectedPaymentId, setSelectedPaymentId] = useState(null);
  const [saveConfirmationOpen, setSaveConfirmationOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [editingPaymentId, setEditingPaymentId] = useState(null);
  const [paymentToDelete, setPaymentToDelete] = useState(null);
  const [loadingPayments, setLoadingPayments] = useState(true);
  const [paymentsError, setPaymentsError] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [deletingPayment, setDeletingPayment] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const tableRef = useRef(null);
  const detailTriggerRef = useRef(null);
  const detailCloseRef = useRef(null);
  const confirmationBackRef = useRef(null);
  const formInitialFocusRef = useRef(null);
  const deleteCancelRef = useRef(null);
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



  const selectedPayment = payments.find((payment) => payment.id === selectedPaymentId) ?? null;

  useEffect(() => {
    if (selectedPaymentId === null) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    detailCloseRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      if (detailTriggerRef.current?.isConnected) detailTriggerRef.current.focus();
    };
  }, [selectedPaymentId]);

  const isPaymentFormOpen = Boolean(paymentForm) && !saveConfirmationOpen;
  const isDeleteConfirmationOpen = Boolean(paymentToDelete);

  useEffect(() => {
    if (saveConfirmationOpen) confirmationBackRef.current?.focus();
    else if (isPaymentFormOpen) formInitialFocusRef.current?.focus();
    else if (isDeleteConfirmationOpen) deleteCancelRef.current?.focus();
  }, [saveConfirmationOpen, isPaymentFormOpen, isDeleteConfirmationOpen]);

  function openPaymentDetails(payment, trigger) {
    detailTriggerRef.current = trigger ?? document.activeElement;
    setSelectedPaymentId(payment.id);
  }

  function closePaymentDetails() {
    setSelectedPaymentId(null);
  }

  function handlePaymentRowClick(event, payment) {
    if (event.defaultPrevented || event.target.closest("button, a, input, select, textarea")) return;
    if (window.getSelection()?.toString()) return;
    openPaymentDetails(payment, event.currentTarget);
  }

  function handlePaymentRowKeyDown(event, payment) {
    if (event.target !== event.currentTarget || event.repeat) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openPaymentDetails(payment, event.currentTarget);
    }
  }

  function openPaymentForm(payment = null) {
    setSaveError("");
    setStatusMessage(null);
    setSaveConfirmationOpen(false);
    setEditingPaymentId(payment?.id ?? null);
    setPaymentForm(payment ? { ...payment } : { ...emptyPaymentForm, requestDate: localToday() });
  }

  function closePaymentForm() {
    if (savingPayment) return;
    setPaymentForm(null);
    setEditingPaymentId(null);
    setSaveConfirmationOpen(false);
  }

  function requestDeletion(payment) {
    closePaymentDetails();
    setStatusMessage(null);
    setDeleteError("");
    setPaymentToDelete(payment);
  }

  function requestSaveConfirmation(event) {
    event.preventDefault();
    if (!paymentForm || savingPayment) return;
    const requiredTextFields = ["supplierName", "description", "customerName", "buyerName", "aspelOrder"];
    if (requiredTextFields.some((field) => !String(paymentForm[field] ?? "").trim())
      || !paymentForm.requestDate || !paymentForm.dueDate) {
      setSaveError("Completa todos los campos obligatorios, incluidos el número de factura Aspel y la fecha de vencimiento.");
      return;
    }
    setSaveError("");
    setSaveConfirmationOpen(true);
  }

  function returnToPaymentForm() {
    if (!savingPayment) setSaveConfirmationOpen(false);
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
    if (!paymentForm || savingPayment || !saveConfirmationOpen) return;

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
      setStatusMessage({
        text: editingPaymentId === null
          ? `Solicitud #${savedPayment.id} registrada correctamente.`
          : `Cambios de la solicitud #${savedPayment.id} guardados correctamente.`,
        notificationNote: true,
      });
      setSaveConfirmationOpen(false);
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
      setStatusMessage({ text: `Solicitud #${paymentToDelete.id} eliminada correctamente.`, notificationNote: false });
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
      if (!elements.length) {
        event.preventDefault();
        return;
      }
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

      {statusMessage && (
        <div className="success-notice" role="status" aria-live="polite" aria-atomic="true">
          <div>
            <strong>{statusMessage.text}</strong>
            {statusMessage.notificationNote && <p>Las notificaciones se incorporarán en una próxima versión.</p>}
          </div>
          <button type="button" className="edit-button" aria-label="Cerrar mensaje"
            onClick={() => setStatusMessage(null)}>✕</button>
        </div>
      )}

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
        <p id="payment-table-help" className="table-help">Haz clic en cualquier parte de la fila para ver el detalle. También puedes usar Tab y Enter.</p>
        <div className="table-container">
          <table ref={tableRef} aria-describedby="payment-table-help">
            <colgroup>
              <col className="column-id" />
              <col className="column-supplier" />
              <col className="column-customer" />
              <col className="column-buyer" />
              <col className="column-amount" />
              <col className="column-rate" />
              <col className="column-rate" />
              <col className="column-difference" />
              <col className="column-status" />
              <col className="column-date" />
              <col className="column-invoice" />
              <col className="column-due-date" />
            </colgroup>
            <thead>
              <tr>
                <th>ID</th>
                <th>Proveedor</th>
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
                <th>Número de factura 
                  <br />Aspel
                </th>
            
                <th>Vencimiento</th>
              </tr>
            </thead>

         
            <tbody>
              {loadingPayments || paymentsError || payments.length === 0 ? (
                <tr>
                  <td colSpan="12" className="empty-state" role={paymentsError ? "alert" : undefined}>
                    {loadingPayments
                      ? "Cargando pagos…"
                      : paymentsError || "Aún no hay pagos. Agrega el primero para comenzar."}
                  </td>
                  
                  
                </tr>
              ) : (
                payments.map((payment) => {
                  const exchangeDifference = calculateExchangeDifference(payment);

                  return (
                    <tr key={payment.id} className={`payment-row status-${payment.status}`}
                      tabIndex={0}
                      aria-label={`Ver detalle de la solicitud #${payment.id}`}
                      aria-haspopup="dialog"
                      aria-controls={selectedPaymentId === payment.id ? "payment-detail-dialog" : undefined}
                      data-detail-open={selectedPaymentId === payment.id ? "true" : undefined}
                      onClick={(event) => handlePaymentRowClick(event, payment)}
                      onKeyDown={(event) => handlePaymentRowKeyDown(event, payment)}>
                      <td>{payment.id}</td>

                      <td>
                        <span className="cell-text">{payment.supplierName}</span>
                      </td>

                      <td><span className="cell-text">{payment.customerName}</span></td>
                      <td><span className="cell-text">{payment.buyerName}</span></td>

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
                      <td><span className="cell-text">{payment.aspelOrder || "—"}</span></td>
                      <td>
                        {payment.dueDate
                          ? payment.dueDate
                              .split("-")
                              .reverse()
                              .join("/")
                          : "—"}
                      </td>

                    </tr>
                  );
                })
              )}

              <tr className="spacer-row" aria-hidden="true">
                <td
                  colSpan="12"
                  style={{ height: `${emptySpaceHeight}px` }}
                ></td>
              </tr>

            </tbody>

            <tfoot>
              <tr>
                <td colSpan="4">
                  Total registrado · {payments.length} solicitudes
                  <span className="total-note">Incluye todos los estatus</span>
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

                <td colSpan="4"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      )}

      {selectedPayment && (
        <div className="modal-backdrop" onClick={(event) => {
          if (event.target === event.currentTarget) closePaymentDetails();
        }}>
          <section id="payment-detail-dialog" className="modal payment-detail-modal" role="dialog" aria-modal="true"
            aria-labelledby="payment-detail-title" aria-describedby="payment-detail-help"
            onKeyDown={(event) => handleModalKeyDown(event, closePaymentDetails)}>
            <div className="modal-header">
              <h2 id="payment-detail-title">Solicitud #{selectedPayment.id}</h2>
              <button ref={detailCloseRef} type="button" className="edit-button"
                aria-label="Cerrar detalle" onClick={closePaymentDetails}>✕</button>
            </div>
            <p id="payment-detail-help" className="form-guidance">Consulta de solo lectura. Los textos se muestran completos.</p>
            <dl className="payment-detail-grid">
              <div><dt>ID</dt><dd>{selectedPayment.id}</dd></div>
              <div><dt>Estatus</dt><dd>{statusLabels[selectedPayment.status] ?? selectedPayment.status}</dd></div>
              <div className="detail-full-width"><dt>Proveedor</dt><dd>{selectedPayment.supplierName}</dd></div>
              <div className="detail-full-width"><dt>Descripción</dt><dd className="detail-description">{selectedPayment.description}</dd></div>
              <div><dt>Cliente</dt><dd>{selectedPayment.customerName}</dd></div>
              <div><dt>Comprador</dt><dd>{selectedPayment.buyerName}</dd></div>
              <div><dt>Importe neto costo venta (USD)</dt><dd>{formatCurrency(Number(selectedPayment.amountUsd), "USD")}</dd></div>
              <div><dt>Ganancia / pérdida cambiaria (MXN)</dt>
                <dd className={getResultClass(calculateExchangeDifference(selectedPayment))}>
                  {calculateExchangeDifference(selectedPayment) === null ? "—" : formatCurrency(calculateExchangeDifference(selectedPayment))}
                </dd>
              </div>
              <div><dt>TC cotizado (MXN/USD)</dt><dd>{formatExchangeRate(selectedPayment.quotedExchangeRate)}</dd></div>
              <div><dt>TC comprado (MXN/USD)</dt><dd>{formatExchangeRate(selectedPayment.purchasedExchangeRate)}</dd></div>
              <div><dt>Fecha de solicitud</dt><dd>{formatDate(selectedPayment.requestDate)}</dd></div>
              <div><dt>Vencimiento</dt><dd>{formatDate(selectedPayment.dueDate)}</dd></div>
              <div className="detail-full-width"><dt>Número de factura Aspel</dt><dd>{selectedPayment.aspelOrder || "—"}</dd></div>
            </dl>
            <footer className="form-actions detail-actions">
              <button type="button" className="danger-button"
                onClick={() => requestDeletion(selectedPayment)}>Eliminar solicitud</button>
              <button type="button" className="secondary-button" onClick={closePaymentDetails}>Cerrar</button>
              <button type="button" onClick={() => {
                closePaymentDetails();
                openPaymentForm(selectedPayment);
              }}>Editar solicitud</button>
            </footer>
          </section>
        </div>
      )}

      {paymentForm && !saveConfirmationOpen && (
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
            <form onSubmit={requestSaveConfirmation}>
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
                    ref={formInitialFocusRef}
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
                 {editingPaymentId === null ? "Revisar solicitud" : "Revisar cambios"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {paymentForm && saveConfirmationOpen && (
        <div className="modal-backdrop">
          <section className="modal save-confirmation-modal" role="dialog" aria-modal="true"
            aria-labelledby="save-confirmation-title" aria-describedby="save-confirmation-description"
            aria-busy={savingPayment}
            onKeyDown={(event) => handleModalKeyDown(event, returnToPaymentForm)}>
            <h2 id="save-confirmation-title">{editingPaymentId === null ? "Confirmar solicitud" : "Confirmar cambios"}</h2>
            <p id="save-confirmation-description" className="confirmation-copy">
              {editingPaymentId === null
                ? "¿Deseas registrar esta solicitud?"
                : `¿Deseas guardar los cambios de la solicitud #${editingPaymentId}?`}
            </p>
            <dl className="confirmation-summary">
              <div><dt>Proveedor</dt><dd>{paymentForm.supplierName}</dd></div>
              <div><dt>Importe</dt><dd>{formatCurrency(Number(paymentForm.amountUsd), "USD")}</dd></div>
              <div><dt>Factura Aspel</dt><dd>{paymentForm.aspelOrder}</dd></div>
              <div><dt>Vencimiento</dt><dd>{formatDate(paymentForm.dueDate)}</dd></div>
            </dl>
            <p className="notification-preview">Las notificaciones se incorporarán en una próxima versión.</p>
            {saveError && <p role="alert">{saveError}</p>}
            <footer className="form-actions">
              <button ref={confirmationBackRef} type="button" className="secondary-button"
                disabled={savingPayment} onClick={returnToPaymentForm}>Volver</button>
              <button type="button" disabled={savingPayment} onClick={savePayment}>
                {savingPayment ? "Guardando…" : editingPaymentId === null ? "Registrar solicitud" : "Confirmar y guardar"}
              </button>
            </footer>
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
              Se eliminará el registro,{" "}
              {" "}De momento, esta acción no se puede deshacer.
            </p>

            {deleteError && <p role="alert">{deleteError}</p>}
            <div className="form-actions">
              <button
                type="button"
                className="secondary-button"
                ref={deleteCancelRef}
                onClick={() => setPaymentToDelete(null)}
                disabled={deletingPayment}
                autoFocus
              >
                Cancelar
              </button>

              <button
                type="button"
                className="danger-button"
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
