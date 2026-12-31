/* Small shared helpers: HTML escaping, modal control, currency rounding. */

function roundCurrency(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

// Modal Helpers
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}
