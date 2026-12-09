/* Exportação somente leitura da consulta de Mobilidade. */
(function (root) {
  'use strict';
  const colunas = ['Motorista', 'Dias Trabalhados', 'Datas Trabalhadas', 'Valor (R$)', 'Status'];
  const semValor = 'Sem Valor Definido';
  const moeda = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
  const dinheiro = centavos => moeda.format(centavos / 100).replace(/\u00a0/g, ' ');
  const realExcel = '"R$" #,##0.00';

  function exportarExcel({competencia, filtro, linhas}) {
    const xlsx = root.XLSX;
    if (!xlsx?.utils || typeof xlsx.writeFile !== 'function') throw new Error('Biblioteca de Excel indisponível.');
    const cabecalho = [['Mobilidade - Auxílio-combustível'], ['Competência', competencia.split('-').reverse().join('/')], ['Filtros', filtro], []];
    const dados = linhas.map(({motorista, dias, datas, valorCentavos, status}) => [motorista, dias, datas, valorCentavos == null ? semValor : valorCentavos / 100, status]);
    const planilha = xlsx.utils.aoa_to_sheet([...cabecalho, colunas, ...dados]);
    planilha['!cols'] = [{wch:38}, {wch:18}, {wch:62}, {wch:22}, {wch:18}];
    planilha['!autofilter'] = {ref:`A${cabecalho.length + 1}:E${cabecalho.length + 1 + dados.length}`};
    dados.forEach((linha, i) => {
      if (typeof linha[3] === 'number') planilha[`D${cabecalho.length + 2 + i}`].z = realExcel;
    });
    const pasta = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(pasta, planilha, 'Mobilidade');
    xlsx.writeFile(pasta, `mobilidade-${competencia}.xlsx`);
  }

  function exportarPdf({competencia, filtro, linhas}) {
    const JsPdf = root.jspdf?.jsPDF;
    if (typeof JsPdf !== 'function') throw new Error('Biblioteca de PDF indisponível.');
    const doc = new JsPdf({orientation:'landscape', unit:'mm', format:'a4'});
    if (typeof doc.autoTable !== 'function') throw new Error('Biblioteca de tabelas PDF indisponível.');
    const margem = 14;
    doc.setFontSize(16);
    doc.text('Mobilidade - Auxílio-combustível', margem, 16);
    doc.setFontSize(10);
    doc.text('Competência: ' + competencia.split('-').reverse().join('/'), margem, 23);
    const filtros = doc.splitTextToSize('Filtros: ' + filtro, doc.internal.pageSize.getWidth() - 2 * margem);
    doc.text(filtros, margem, 29);
    doc.autoTable({
      startY:30 + filtros.length * 5,
      margin:{top:14, left:margem, right:margem},
      head:[colunas],
      body:linhas.map(({motorista, dias, datas, valorCentavos, status}) => [motorista, dias, datas, valorCentavos == null ? semValor : dinheiro(valorCentavos), status]),
      styles:{fontSize:9, overflow:'linebreak'},
      columnStyles:{0:{cellWidth:48}, 1:{cellWidth:25, halign:'center'}, 3:{cellWidth:38, halign:'right'}, 4:{cellWidth:34}},
      rowPageBreak:'avoid',
      showHead:'everyPage'
    });
    doc.save(`mobilidade-${competencia}.pdf`);
  }

  root.FMMobilidadeExportacao = {excel:exportarExcel, pdf:exportarPdf};
})(typeof window !== 'undefined' ? window : globalThis);
