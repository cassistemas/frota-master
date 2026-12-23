/* Controles compartilhados somente pelas abas do Controle de Diárias. */
(function (root) {
  'use strict';

  function botoes(pagina, total, atributo) {
    function botao(acao, rotulo, desabilitado) {
      return '<button type="button" class="btn btn-sm btn-outline-secondary" ' + atributo + '="' + acao + '"' + (desabilitado ? ' disabled' : '') + '>' + rotulo + '</button>';
    }
    return '<nav class="fm-diarias-paginacao" aria-label="Paginação dos lançamentos">' +
      '<div class="fm-diarias-paginacao-grupo">' + botao('primeira', '« Primeira', pagina <= 1) + botao('anterior', '‹ Anterior', pagina <= 1) + '</div>' +
      '<span class="fm-diarias-paginacao-contador" aria-live="polite">PÁGINA ' + pagina + ' DE ' + total + '</span>' +
      '<div class="fm-diarias-paginacao-grupo">' + botao('proxima', 'Próxima ›', pagina >= total) + botao('ultima', 'Última »', pagina >= total) + '</div></nav>';
  }

  function destino(acao, pagina, total) {
    if (acao === 'primeira') return 1;
    if (acao === 'anterior') return Math.max(1, pagina - 1);
    if (acao === 'proxima') return Math.min(total, pagina + 1);
    if (acao === 'ultima') return total;
    return null;
  }

  function focar(container, atributo, acao) {
    if (!container || typeof container.querySelector !== 'function') return;
    var foco = container.querySelector('[' + atributo + '="' + acao + '"]:not(:disabled)') || container.querySelector('button:not(:disabled)');
    if (foco) foco.focus({preventScroll:true});
  }

  function montar(container, pagina, total, navegar) {
    if (!container) return;
    container.innerHTML = botoes(pagina, total, 'data-diarias-pagina');
    container.onclick = function (e) {
      var botao = e.target.closest('[data-diarias-pagina]');
      if (!botao || botao.disabled) return;
      var proxima = destino(botao.dataset.diariasPagina, pagina, total);
      if (proxima == null || proxima === pagina) return;
      navegar(proxima);
      focar(container, 'data-diarias-pagina', botao.dataset.diariasPagina);
    };
  }

  var api = {botoes:botoes, destino:destino, montar:montar, focar:focar, porPagina:15};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FMDiariasPaginacao = api;
})(typeof window !== 'undefined' ? window : globalThis);
