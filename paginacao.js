// ==========================
// PAGINAÇÃO GLOBAL
// ==========================

// ==========================
// FORMATAÇÃO DE DATA BR
// ==========================
function formatarDataBR(data) {
    if (!data) return '--';

    // evita erro de fuso horário
    const partes = data.split('-');
    if (partes.length !== 3) return data;

    return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

const PAGINACAO = {
    itensPorPagina: 15,

    paginas: {},
};

let paginaInicialMultasDefinida = false;

function getPneusFiltrados() {
    const filtro = document.getElementById('filtroPneu')?.value?.toLowerCase() || '';
    const veiculo = document.getElementById('filtroPVeiculo')?.value || '';
    const status = document.getElementById('filtroPStatus')?.value || '';
    return (db.pneus || []).filter(p =>
        (!filtro || [p.pnumero, p.pmarca, p.pmodelo, p.pmedida]
            .map(valor => valor || '').join(' ').toLowerCase().includes(filtro)) &&
        (!veiculo || p.pveiculo === veiculo) && (!status || p.pstatus === status));
}

const fmExibirInativos = { veiculos: false, motoristas: false };

function fmCadastroInativo(modulo, item) {
    const status = modulo === 'veiculos' ? item?.vstatus : item?.motStatus;
    return String(status || '').trim().toUpperCase() === (modulo === 'veiculos' ? 'VENDIDO' : 'INATIVO');
}

function fmAbaCadastros(modulo, tabelaId) {
    const tabela = document.getElementById(tabelaId)?.closest?.('table');
    if (!tabela) return;
    let abas = document.getElementById('fmAbasCadastro-' + modulo);
    if (!abas) {
        abas = document.createElement('div');
        abas.id = 'fmAbasCadastro-' + modulo;
        abas.className = 'd-flex gap-2 mb-2';
        const alvo = tabela.closest('.table-responsive') || tabela;
        alvo.before(abas);
    }
    const controleOpacidade = modulo === 'veiculos' && window.FMOpacidade?.podeAcessar() ? window.FMOpacidade : null;
    const opacidade = controleOpacidade?.aberta();
    abas.innerHTML = [false, true].map(inativos => {
        const selecionada = !opacidade && fmExibirInativos[modulo] === inativos;
        return `<button type="button" class="btn btn-sm ${selecionada ? 'btn-primary' : 'btn-outline-secondary'}" aria-pressed="${selecionada}" onclick="fmTrocarAbaCadastros('${modulo}',${inativos})">${inativos ? 'Inativos' : 'Ativos'}</button>`;
    }).join('');
    if (controleOpacidade) {
        abas.insertAdjacentHTML('beforeend', `<button type="button" class="btn btn-sm ${opacidade ? 'btn-primary' : 'btn-outline-secondary'}" aria-controls="fmPainelOpacidade" aria-pressed="${!!opacidade}" onclick="FMOpacidade.abrir()">Opacidade</button>`);
        if (opacidade) controleOpacidade.render();
    }
}

function fmTrocarAbaCadastros(modulo, inativos) {
    const saiuOpacidade = modulo === 'veiculos' && window.FMOpacidade?.aberta();
    if (saiuOpacidade) window.FMOpacidade.fechar();
    if (!saiuOpacidade && fmExibirInativos[modulo] === inativos) return;
    fmExibirInativos[modulo] = inativos;
    PAGINACAO.paginas[modulo] = 1;
    renderModulo(modulo);
    document.getElementById('fmAbasCadastro-' + modulo)?.querySelector('[aria-pressed="true"]')?.focus();
}

// Usa a mesma lista que o usuário vê; o total bruto não serve quando há filtros.
function fmListaPaginadaParaCadastro(modulo) {
    switch (modulo) {
        case 'multas': return getMultasFiltradas();
        case 'manutencoes': return getManutencoesFiltradas();
        case 'saidaVeiculos': return getSaidaVeiculosFiltrados();
        case 'terceiros': return getTerceirosFiltrados();
        case 'diarias': return getDiariasFiltradas();
        case 'combustivel': return obterCombustiveisFiltrados(true);
        case 'pneus': return getPneusFiltrados();
        case 'veiculos': case 'motoristas': {
            const lista = window.FMFiltrosCadastros?.lista(modulo) || db[modulo] || [];
            return lista.filter(item => fmCadastroInativo(modulo, item) === !!fmExibirInativos[modulo]);
        }
        case 'fornecedores':
            return window.FMFiltrosCadastros?.lista(modulo) || db[modulo] || [];
        default: return null;
    }
}

function fmMostrarCadastroSalvo(modulo, registro) {
    const lista = fmListaPaginadaParaCadastro(modulo);
    if (!lista) {
        window.FMPaginacaoUniversal?.mostrarCadastro(modulo, registro);
        return;
    }
    const posicao = lista.findIndex(item => item === registro ||
        (registro._rid && item && item._rid === registro._rid));
    if (posicao < 0) {
        if (db[modulo]?.some(item => item === registro || (registro._rid && item?._rid === registro._rid))) {
            fmAvisarCadastroFiltrado();
        }
        return;
    }
    const pagina = Math.floor(posicao / PAGINACAO.itensPorPagina) + 1;
    PAGINACAO.paginas[modulo] = pagina;
    if (modulo === 'multas') paginaInicialMultasDefinida = true;
    try { localStorage.setItem('pagina_' + modulo, pagina); } catch (_) {}
    renderModulo(modulo);
}

function fmAvisarCadastroFiltrado() {
    window.alert('Registro salvo. Ele não aparece na lista com os filtros atuais.');
}

function fmOpcoesPaginaCadastro(modulo, indice, registro) {
    if (indice !== '' || !registro) return undefined;
    let tratado = false;
    return { aoEstado(estado) {
        if (estado !== 'confirmado' || tratado) return;
        tratado = true;
        try {
            fmMostrarCadastroSalvo(modulo, registro);
        } catch (erro) {
            console.error('Não foi possível mostrar a página do cadastro:', erro);
        }
    } };
}

function obterPagina(modulo){

    const total = db[modulo]?.length || 0;

    const totalPaginas = Math.max(
        1,
        Math.ceil(total / PAGINACAO.itensPorPagina)
    );

    if(PAGINACAO.paginas[modulo] === undefined){

        const paginaSalva = Number(
            localStorage.getItem("pagina_" + modulo)
        );

        if(
            paginaSalva >= 1 &&
            paginaSalva <= totalPaginas
        ){
            PAGINACAO.paginas[modulo] = paginaSalva;
        }else{
            PAGINACAO.paginas[modulo] = totalPaginas;
        }

    }

    return PAGINACAO.paginas[modulo];
}

function obterPaginaCustom(modulo, totalItens) {

    const totalPaginas = Math.ceil(totalItens / PAGINACAO.itensPorPagina);

    if (!PAGINACAO.paginas[modulo]) {
        PAGINACAO.paginas[modulo] = totalPaginas > 0 ? totalPaginas : 1;
    }

    if (PAGINACAO.paginas[modulo] > totalPaginas) {
        PAGINACAO.paginas[modulo] = totalPaginas || 1;
    }

    return PAGINACAO.paginas[modulo];
}

function mudarPagina(modulo, direcao) {
    const total = (fmListaPaginadaParaCadastro(modulo) || db[modulo] || []).length;
    const totalPaginas = Math.max(1, Math.ceil(total / PAGINACAO.itensPorPagina));
    const paginaAtual = obterPaginaCustom(modulo, total) + direcao;
    PAGINACAO.paginas[modulo] = Math.min(totalPaginas, Math.max(1, paginaAtual));
    localStorage.setItem('pagina_' + modulo, PAGINACAO.paginas[modulo]);
    renderModulo(modulo);
}

function irPrimeiraPagina(modulo){

    PAGINACAO.paginas[modulo]=1;

    renderModulo(modulo);

}

function irUltimaPagina(modulo){
    const total = (fmListaPaginadaParaCadastro(modulo) || db[modulo] || []).length;
    PAGINACAO.paginas[modulo] = Math.max(1, Math.ceil(total / PAGINACAO.itensPorPagina));
    renderModulo(modulo);
}

function getDadosPaginados(modulo) {
    const pagina = obterPagina(modulo);
    const inicio = (pagina - 1) * PAGINACAO.itensPorPagina;
    const fim = inicio + PAGINACAO.itensPorPagina;

    return db[modulo].slice(inicio, fim);
}

function getDadosPaginadosCustom(lista, modulo) {

    const pagina = obterPaginaCustom(modulo, lista.length);
    const inicio = (pagina - 1) * PAGINACAO.itensPorPagina;
    const fim = inicio + PAGINACAO.itensPorPagina;

    return lista.slice(inicio, fim);
}

function irParaUltimaPagina(modulo){
    const total = (fmListaPaginadaParaCadastro(modulo) || db[modulo] || []).length;
    PAGINACAO.paginas[modulo] = Math.max(1, Math.ceil(total / PAGINACAO.itensPorPagina));
}

function getMultasFiltradas() {

    // 🔥 se DOM ainda não carregou → não filtra
if (!document.getElementById('filtroMuVeiculo')) {
    return db.multas || [];
}

    if (!db.multas || db.multas.length === 0) return [];

    let dados = [...db.multas];

    const veiculo = document.getElementById('filtroMuVeiculo')?.value || '';
    const motorista = document.getElementById('filtroMuMotorista')?.value || '';
    const infracao = document.getElementById('filtroMuInfracao')?.value || '';
    const status = document.getElementById('filtroMuStatus')?.value || '';
    const indicacao = document.getElementById('filtroMuIndicacao')?.value || '';
    const dataIni = document.getElementById('filtroMuDataIni')?.value || '';
    const dataFim = document.getElementById('filtroMuDataFim')?.value || '';
    const valorMin = document.getElementById('filtroMuValorMin')?.value || '';
    const valorMax = document.getElementById('filtroMuValorMax')?.value || '';
    const ait = document.getElementById('filtroMuAIT')?.value?.toLowerCase() || '';
    const renainf = document.getElementById('filtroMuRenainf')?.value?.toLowerCase() || '';

if (
    !veiculo &&
    !motorista &&
    !infracao &&
    !status &&
    !indicacao &&
    !dataIni &&
    !dataFim &&
    !valorMin &&
    !valorMax &&
    !ait &&
    !renainf
) {
    return dados;
}

   return dados.filter(mu => {

    return (
       (!veiculo || 
    String(mu.muveiculo || mu.veiculo || '')
    .toLowerCase()
    .trim() === veiculo.toLowerCase().trim()
) &&
(!motorista || 
    String(mu.mumotorista || mu.motorista || '')
    .toLowerCase()
    .trim() === motorista.toLowerCase().trim()
) &&
(!infracao ||
    String(mu.muinfracao || mu.infracao || '')
    .toLowerCase()
    .trim() === infracao.toLowerCase().trim()
) &&
        (!status || mu.mustatus == status)
        &&
        (!indicacao ||
 String(mu.muindicacao ?? "Não").trim().toUpperCase() ===
 String(indicacao).trim().toUpperCase())
         &&
        (!dataIni || (mu.mudata || mu.data) >= dataIni)
        &&
        (!dataFim || (mu.mudata || mu.data) <= dataFim)
        &&
        (!valorMin || moedaParaFloat(mu.muvalor || mu.valor) >= parseFloat(valorMin))
        &&
        (!valorMax || moedaParaFloat(mu.muvalor || mu.valor) <= parseFloat(valorMax))
        &&
        (!ait || (mu.muait || '').toLowerCase().includes(ait))
        &&
       (!renainf || (mu.murenainf || '').toLowerCase().includes(renainf))

    );

});
}

function getManutencoesFiltradas(){

    if(!db.manutencoes) return [];

    let dados = [...db.manutencoes];

    const veiculo =
    document.getElementById('filtroManVeiculo')?.value || '';

    const fornecedor =
    document.getElementById('filtroManFornecedor')?.value || '';

    const dataIni =
    document.getElementById('filtroManDataIni')?.value || '';

    const dataFim =
    document.getElementById('filtroManDataFim')?.value || '';

    const kmMin =
    document.getElementById('filtroManKmMin')?.value || '';

    const kmMax =
    document.getElementById('filtroManKmMax')?.value || '';

    const nf =
    document.getElementById('filtroManNF')?.value?.toLowerCase() || '';

    const servico =
    document.getElementById('filtroManServico')?.value?.toLowerCase() || '';

    const tipo = document.getElementById('filtroManTipo')?.value || '';

    const txt = x => String(x == null ? '' : x).trim().toLowerCase();

    const numKm = x => {
        const t = String(x == null ? '' : x).trim();
        if(!t) return 0;
        const n = t.indexOf(',') >= 0 ? t.replace(/\./g,'').replace(',','.') : t.replace(/\./g,'');
        const r = parseFloat(String(n).replace(/[^\d.-]/g,''));
        return isNaN(r) ? 0 : r;
    };

    const dataISO = x => {
        const t = String(x == null ? '' : x).trim();
        if(!t) return '';
        if(/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0,10);
        const m = t.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        return m ? (m[3] + '-' + m[2] + '-' + m[1]) : '';
    };

    return dados.filter(m => {

        const dt = dataISO(m.mdata);

        return (

            (!veiculo || txt(m.mveiculo) === txt(veiculo))

            &&

            (!fornecedor || txt(m.mfornecedor) === txt(fornecedor))

            &&

            (!dataIni || (dt && dt >= dataIni))

            &&

            (!dataFim || (dt && dt <= dataFim))

            &&

            (!kmMin || numKm(m.mkm) >= numKm(kmMin))

            &&

            (!kmMax || numKm(m.mkm) <= numKm(kmMax))

            &&

            (!nf || txt(m.mnf).includes(nf))

            &&

            (!servico || txt(m.mservico).includes(servico))

            &&

            (!tipo || window.FMManutencaoTipos.tipo(m) === tipo)

        );


    });

}

function renderPaginacao(modulo, containerId){

    const total=db[modulo].length;

    const totalPaginas=Math.max(
        1,
        Math.ceil(total/PAGINACAO.itensPorPagina)
    );

    const pagina=obterPagina(modulo);

    const container=document.getElementById(containerId);

    if(!container) return;

    container.innerHTML=`

<div class="paginacao-global">

<button
${pagina===1?'disabled':''}
onclick="irPrimeiraPagina('${modulo}')">

<< Primeira

</button>

<button
${pagina===1?'disabled':''}
onclick="mudarPagina('${modulo}',-1)">

< Anterior

</button>

<div class="pagina-info">

Página ${pagina} de ${totalPaginas}

</div>

<button
${pagina===totalPaginas?'disabled':''}
onclick="mudarPagina('${modulo}',1)">

Próxima >

</button>

<button
${pagina===totalPaginas?'disabled':''}
onclick="irUltimaPagina('${modulo}')">

Última >>

</button>

</div>

`;

}



function aplicarFiltroMultas(){
    PAGINACAO.paginas['multas'] = 1;
    renderModulo('multas');
}

function limparFiltroMultas(){
[
 'filtroMuVeiculo',
 'filtroMuMotorista',
 'filtroMuInfracao',
 'filtroMuStatus',
 'filtroMuIndicacao',
 'filtroMuDataIni',
 'filtroMuDataFim',
 'filtroMuAIT',
 'filtroMuRenainf',
 'filtroMuValorMin',
 'filtroMuValorMax'
].forEach(id => {

        const el = document.getElementById(id);

        if(el) el.value = '';

    });

    // 🔥 volta para última página
    irParaUltimaPagina('multas');

    // 🔥 renderiza novamente
    renderModulo('multas');
}

// ==========================
// INTEGRAÇÃO COM RENDER
// ==========================

function corStatusMulta(status) {
    switch (status) {
        case 'Pago':
        case 'Enviadas RH':
            return 'bg-success';

        case 'Recurso':
        case 'Em Recurso':
            return 'bg-warning text-dark';

        default:
            return 'bg-danger';
    }
}

let paginaAnteriorManutencao = 1;

function aplicarFiltroManutencoes(){

    paginaAnteriorManutencao =
        PAGINACAO.paginas['manutencoes'] || 1;

    PAGINACAO.paginas['manutencoes'] = 1;

    renderModulo('manutencoes');
}

function fmTextoSimples(v){
    return String(v == null ? '' : v).trim().toUpperCase();
}

// Regras do sistema: placa sempre vem do cadastro de veículos (ignora vendidos)
// e o vínculo motorista <-> veículo é o mesmo usado nos demais módulos.
function fmVeiculoDoMotorista(nome){
    if(!nome || !db || !Array.isArray(db.veiculos)) return '';
    const alvo = fmTextoSimples(nome);
    const achado = db.veiculos.find(v =>
        fmTextoSimples(v && v.vmotorista) === alvo &&
        fmTextoSimples(v && v.vstatus) !== 'VENDIDO'
    );
    return achado ? achado.vplaca : '';
}

function fmMotoristaDoVeiculo(placa){
    if(!placa || !db || !Array.isArray(db.veiculos)) return '';
    const alvo = fmTextoSimples(placa);
    const achado = db.veiculos.find(v => fmTextoSimples(v && v.vplaca) === alvo);
    return achado ? (achado.vmotorista || '') : '';
}

function vincularDiariaPorMotorista(){
    const motorista = document.getElementById('dimotorista');
    const veiculo = document.getElementById('diveiculo');
    if(!motorista || !veiculo) return;

    const placa = fmVeiculoDoMotorista(motorista.value);
    if(!placa) return;

    if(!Array.from(veiculo.options).some(o => o.value === placa)){
        const extra = document.createElement('option');
        extra.value = placa;
        extra.textContent = placa;
        veiculo.appendChild(extra);
    }
    veiculo.value = placa;
}

function vincularDiariaPorVeiculo(){
    const motorista = document.getElementById('dimotorista');
    const veiculo = document.getElementById('diveiculo');
    if(!motorista || !veiculo) return;

    const nome = fmMotoristaDoVeiculo(veiculo.value);
    if(!nome) return;

    if(!Array.from(motorista.options).some(o => o.value === nome)){
        const extra = document.createElement('option');
        extra.value = nome;
        extra.textContent = nome;
        motorista.appendChild(extra);
    }
    motorista.value = nome;
}

function alterarStatusDiaria(indice, status){
    if(!db || !Array.isArray(db.diarias)) return;

    const registro = db.diarias[Number(indice)];
    const permitidos = ['Pendente','Enviadas RH','Pago'];
    if(!registro || !permitidos.includes(status)) return;
    const anterior = Object.assign({}, registro);
    if((registro.distatus || 'Pendente') === status) return;
    db.diarias[Number(indice)] = typeof fmPrepararRegistro === 'function'
        ? fmPrepararRegistro('diarias', Object.assign({}, registro, {distatus: status, atualizadoEm: new Date().toISOString()}), registro)
        : Object.assign({}, registro, {distatus: status, atualizadoEm: new Date().toISOString()});
    window.fmPularSincronizacaoPreUmaVez = true;
    Promise.resolve(typeof salvarNuvem === 'function' ? salvarNuvem(['diarias']) : false).then(function(ok){
        if(ok === false) throw new Error('Falha ao salvar status');
        renderModulo('diarias');
    }).catch(function(){
        db.diarias[Number(indice)] = anterior;
        renderModulo('diarias');
        alert('Não foi possível alterar o status agora. Tente novamente.');
    });
}

function getDiariasFiltradas(){

    if(!db.diarias) return [];

    let dados = [...db.diarias];

    const motorista =
    document.getElementById('filtroDiMotorista')?.value || '';

    const veiculoFiltro =
    document.getElementById('filtroDiVeiculo')?.value || '';


    const status =
    document.getElementById('filtroDiStatus')?.value || '';

    const dataIni =
    document.getElementById('filtroDiDataIni')?.value || '';

    const dataFim =
    document.getElementById('filtroDiDataFim')?.value || '';

    const valorMin =
    document.getElementById('filtroDiValorMin')?.value || '';

    const valorMax =
    document.getElementById('filtroDiValorMax')?.value || '';

    return dados.filter(d => {

        const valor =
        moedaParaFloat(d.divalor || 0);

        const nomeDiaria =
    String(d.dimotorista || '')
    .trim()
    .toLowerCase();

const nomeFiltro =
    String(motorista || '')
    .trim()
    .toLowerCase();

return (

    (!motorista ||
    nomeDiaria === nomeFiltro)

    &&

    (!veiculoFiltro ||
    fmTextoSimples(d.diveiculo) === fmTextoSimples(veiculoFiltro))


    &&

    (!status ||
    (d.distatus || 'Pendente') === status)

    &&

    (!dataIni ||
    d.didata >= dataIni)

    &&

    (!dataFim ||
    d.didata <= dataFim)

    &&

    (!valorMin ||
    valor >= parseFloat(valorMin))

    &&

    (!valorMax ||
    valor <= parseFloat(valorMax))

);

    });

}

function aplicarFiltroDiarias(){

    PAGINACAO.paginas['diarias'] = 1;

    renderModulo('diarias');
}

function limparFiltroDiarias(){

    [
        'filtroDiMotorista',
        'filtroDiVeiculo',
         'filtroDiStatus',
        'filtroDiDataIni',
        'filtroDiDataFim',
        'filtroDiValorMin',
        'filtroDiValorMax'
    ].forEach(id => {

        const el = document.getElementById(id);

        if(el) el.value = '';

    });

    renderModulo('diarias');
}

function getSaidaVeiculosFiltrados() {
    if (!db.saidaVeiculos) return [];

    let dados = [...db.saidaVeiculos];

    // Captura dos filtros
    const reserva = document.getElementById("filtroSVReserva")?.value.toLowerCase().trim() || "";
    const veiculo = document.getElementById("filtroSVVeiculo")?.value.toLowerCase().trim() || "";
    const motorista = document.getElementById("filtroSVMotorista")?.value.toLowerCase().trim() || "";
    const dataIni = document.getElementById("filtroSVDataIni")?.value || "";
    const dataFim = document.getElementById("filtroSVDataFim")?.value || "";

    return dados.filter(s => {
        // Normaliza os valores do registro para comparação (garantindo que não quebre se estiver vazio)
        const svReserva = String(s.svnumeroreserva || "").toLowerCase().trim();
        const svVeiculo = String(s.svveiculo || "").toLowerCase().trim();
        const svMotorista = String(s.svmotorista || "").toLowerCase().trim();

        return (
            (!reserva || svReserva.includes(reserva)) &&
            (!veiculo || svVeiculo === veiculo) &&
            (!motorista || svMotorista.includes(motorista)) &&
            (!dataIni || s.svdataSaida >= dataIni) &&
            (!dataFim || s.svdataSaida <= dataFim)
        );
    });
}

function aplicarFiltroSaidaVeiculos(){

    PAGINACAO.paginas["saidaVeiculos"]=1;

    renderModulo("saidaVeiculos");

}

function limparFiltroSaidaVeiculos(){

    [

    "filtroSVReserva",

    "filtroSVVeiculo",

    "filtroSVMotorista",

    "filtroSVDataIni",

    "filtroSVDataFim"

    ].forEach(id=>{

        const el=document.getElementById(id);

        if(el) el.value="";

    });

    renderModulo("saidaVeiculos");

}

function veiculoEmUso(
    veiculo,
    dataSaida,
    horaSaida,
    dataChegada,
    horaChegada,
    ignorarIndex = -1
){

    if(!db.saidaVeiculos) return false;

    const inicioNovo = new Date(`${dataSaida}T${horaSaida}`);
    const fimNovo    = new Date(`${dataChegada}T${horaChegada}`);

    return db.saidaVeiculos.some((s, i) => {

        if(i === ignorarIndex) return false;

        if(s.svveiculo !== veiculo) return false;

        // ignora reservas canceladas/finalizadas se desejar
        if(s.svreserva !== "Reservado") return false;

        const inicioExistente = new Date(
            `${s.svdataSaida}T${s.svhoraSaida}`
        );

        const fimExistente = new Date(
            `${s.svdataChegada}T${s.svhoraChegada}`
        );

        // verifica sobreposição dos períodos
        return (
            inicioNovo < fimExistente &&
            fimNovo > inicioExistente
        );

    });

}

function totalVeiculosEmViagem(){

    if(!db.saidaVeiculos) return 0;

    return db.saidaVeiculos.filter(s =>

        s.svstatus === "Em Viagem"

    ).length;

}

function textoSeguroSaidaVeiculo(valor){
    return String(valor == null ? "" : valor)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function observacaoSaidaVeiculo(registro){
    if(!registro) return "--";

    const observacao = registro.svobs ?? registro.svobservacao ?? registro.observacao ?? registro.obs ?? "";
    const texto = String(observacao).trim();

    return texto ? textoSeguroSaidaVeiculo(texto) : "--";
}

function renderModulo(modulo){

if (modulo === 'seguros') {
    window.FMSegurosFrota?.render();
    return;
}

if ((modulo === 'diarias' || modulo === 'plantoes') && window.FMPlantao) window.FMPlantao.render();
if (modulo === 'plantoes') return;

if (!PAGINACAO.paginas[modulo]) {
    PAGINACAO.paginas[modulo] = 1;
}

    const btnSet = (m,i) => `<td class="veiculos-acoes-celula"><div class="veiculos-acoes">${m === 'veiculos' ? `<button class="btn-edit btn-km-veiculo" type="button" title="Atualizar quilometragem" aria-label="Atualizar quilometragem" onclick="atualizarKmVeiculo(${i})">🛣 <span>KM</span></button><button class="btn-edit btn-historico-km" type="button" title="Ver histórico de KM" aria-label="Ver histórico de KM" onclick="abrirHistoricoKmVeiculo(${i})">◷</button>` : ''}<button class="btn-edit" type="button" title="Editar veículo" aria-label="Editar veículo" onclick="editar('${m}',${i})">✎</button><button class="btn-del" type="button" title="Excluir veículo" aria-label="Excluir veículo" onclick="deletar('${m}',${i})">✕</button></div></td>`;

    if(modulo === 'veiculos'){
        fmAbaCadastros('veiculos', 'listaVeiculos');
        const dados = getDadosPaginadosCustom(fmListaPaginadaParaCadastro('veiculos'), 'veiculos');

        document.getElementById('listaVeiculos').innerHTML =
        dados.map(v=>{
            const realIndex = db.veiculos.indexOf(v);
            const kmTotal = typeof window.fmKmTotalVeiculo === 'function' ? window.fmKmTotalVeiculo(v) : 0;
            return `
            <tr>
            <td><b>${v.vplaca}</b></td>
            <td>${v.vmodelo}</td>
            <td>${v.vtipo || '--'}</td>
            <td>${v.vkminicial ? v.vkminicial + ' KM' : '--'}</td>
            <td>${v.vkm ? v.vkm + ' KM' : '--'}</td>
            <td>${Number(kmTotal || 0).toLocaleString('pt-BR')} KM</td>
            <td>${v.vmotorista || '--'}</td>
            <td>${v.vpbt || '--'} Kg</td>
            <td>${v.vtara || '--'} Kg</td>
            <td>${v.vpliquido || '--'} Kg</td>
            <td>${v.vm3 || '--'} m³</td>
            <td style="color:#212529;font-weight:700;">
    ${v.vmedidas || '--'}
</td>
            <td>${fmCadastroInativo('veiculos', v) ? 'Vendido' : (typeof fmSeletorStatusVeiculo === 'function' ? fmSeletorStatusVeiculo(v, realIndex) : (v.vstatus || 'Ativo'))}</td>
            ${fmCadastroInativo('veiculos', v) ? `<td><button type="button" class="btn btn-sm btn-outline-primary" onclick="mudarStatusVeiculo(${realIndex},'Ativo',this)">Reativar</button> <button type="button" class="btn-edit" title="Ver histórico de KM" aria-label="Ver histórico de KM" onclick="abrirHistoricoKmVeiculo(${realIndex})">◷</button></td>` : btnSet('veiculos', realIndex)}
            </tr>
            `;
        }).join('');

        renderPaginacao('veiculos','paginacaoVeiculos');
    }

    if(modulo === 'diarias'){

    if(
        document.getElementById('dimotorista')
        .options.length <= 1
    ){
        carregarMotoristasSelect('dimotorista');
    }

    if(
        document.getElementById('filtroDiMotorista')
        .options.length <= 1
    ){
        carregarMotoristasSelect('filtroDiMotorista');
    }

    if(typeof carregarVeiculosSelect === 'function'){
        carregarVeiculosSelect('diveiculo');
        carregarVeiculosSelect('filtroDiVeiculo');
    }


const filtrados = getDiariasFiltradas();

document.getElementById('totalDiariasQtd').innerText =
filtrados.length;

const totalDiarias = filtrados.reduce((acc,d)=>{

    return acc + moedaParaFloat(d.divalor || 0);

},0);

document.getElementById('totalDiariasValor').innerText =

floatParaMoeda(totalDiarias);

const dados = getDadosPaginadosCustom(
    filtrados,
    'diarias'
);

    document.getElementById('listaDiarias').innerHTML =

    dados.map(d => {

        const realIndex = db.diarias.indexOf(d);

        return `
       <tr>

    <td>${d.dimotorista || '--'}</td>

    <td><b>${d.diveiculo || '--'}</b></td>

    <td>${formatarDataBR(d.didata)}</td>

    <td>${d.divalor || '--'}</td>

    <td>${d.dicoleta || '--'}</td>

<td>
    <select class="form-select form-select-sm fw-semibold fm-status-rapido fm-status-diaria ${fmClasseStatusCor(d.distatus || 'Pendente')}"
    onchange="alterarStatusDiaria(${realIndex}, this.value)">
        <option value="Pendente" ${(d.distatus || 'Pendente') === 'Pendente' ? 'selected' : ''}>Pendente</option>
        <option value="Enviadas RH" ${d.distatus === 'Enviadas RH' ? 'selected' : ''}>Enviadas RH</option>
        <option value="Pago" ${d.distatus === 'Pago' ? 'selected' : ''}>Pago</option>
    </select>
</td>


<td>${d.diobs || '--'}</td>

<td>

                <button class="btn-edit"
                onclick="editar('diarias',${realIndex})">
                ✎
                </button>

                <button class="btn-del"
                onclick="deletar('diarias',${realIndex})">
                ✕
                </button>

            </td>

        </tr>
        `;

    }).join('');

    const pager = window.FMDiariasPaginacao;
    if (pager) {
        const paginas = Math.max(1, Math.ceil(filtrados.length / PAGINACAO.itensPorPagina));
        pager.montar(document.getElementById('paginacaoDiarias'), PAGINACAO.paginas.diarias || 1, paginas, destino => {
            PAGINACAO.paginas.diarias = destino;
            renderModulo('diarias');
        });
    } else {
        renderPaginacaoCustom(filtrados, 'diarias', 'paginacaoDiarias');
    }
}

    if(modulo === 'fornecedores'){
    const dados = getDadosPaginados('fornecedores');

    document.getElementById('listaFornecedores').innerHTML =
    dados.map((f,i)=>{
        const realIndex = db.fornecedores.indexOf(f);
        return `
<tr>
<td>${f.fnome || ''}</td>
<td>${f.ffantasia || ''}</td>
<td>${f.fresp || ''}</td>
<td>${f.fcnpj || ''}</td>
<td>${f.ftel || ''}</td>
<td>${f.femail || ''}</td>
<td>${f.fcidade || ''}</td>
<td>${f.fuf || ''}</td>

<td class="text-nowrap">
    <button class="btn-edit"
        onclick="editar('fornecedores',${realIndex})">
        ✎
    </button>

    <button class="btn-del"
        onclick="deletar('fornecedores',${realIndex})">
        ✕
    </button>
</td>
</tr>
`;
    }).join('');

    renderPaginacao('fornecedores','paginacaoFornecedores');
}

    if(modulo === 'manutencoes'){

    const filtrados =
getManutencoesFiltradas();

const dados =
getDadosPaginadosCustom(
    filtrados,
    'manutencoes'
);

const total =
filtrados;

    const totalGasto =
    total.reduce((s,m)=>{

        return s + (
        typeof totalManutencaoRegistro === 'function'
        ? totalManutencaoRegistro(m)
        : moedaParaFloat(m.mvalor || '0')
        );

    },0);

    document.getElementById(
    'totalManutencoesQtd'
    ).innerText =
    total.length;

    document.getElementById(
    'totalManutencoesValor'
    ).innerText =
    floatParaMoeda(totalGasto);

    document.getElementById(
    'ticketMedioManutencao'
    ).innerText =
    floatParaMoeda(
    total.length
    ?
    totalGasto/total.length
    :
    0
    );

    if(total.length){

        const ultima =
        [...total]
        .sort((a,b)=>
        b.mdata.localeCompare(a.mdata)
        )[0];

        document.getElementById(
        'ultimaManutencao'
        ).innerText =
        formatarDataBR(
        ultima.mdata
        );

    }

    document.getElementById(
    'listaManutencao'
    ).innerHTML =

    dados.map(m=>{

        const idx =
        db.manutencoes.indexOf(m);

        return `
        <tr>

        <td>${m.mveiculo}</td>
        <td>${formatarDataBR(m.mdata)}</td>
        <td>${m.mkm}</td>
        <td>${m.mnf||''}</td>
        <td>${m.mvalor||''}</td>
        <td>${m.mnfse||''}</td>
        <td>${m.mvalornfse||''}</td>
        <td>${m.mtotal|| (typeof floatParaMoeda==='function' && typeof totalManutencaoRegistro==='function' ? floatParaMoeda(totalManutencaoRegistro(m)) : '')}</td>
        <td>${Number(m.mparcelas) > 1 ? m.mparcelas + 'x' : 'À vista'}</td>
        <td>${window.FMManutencaoTipos.tipo(m)}</td>
        <td>${m.mfornecedor}</td>
        <td>${m.mservico}</td>

        <td>

        <button
        class="btn-edit"
        onclick="editar('manutencoes',${idx})">
        ✎
        </button>

        <button
        class="btn-del"
        onclick="deletar('manutencoes',${idx})">
        ✕
        </button>

        </td>

        </tr>
        `;

    }).join('');

    renderPaginacaoCustom(
    filtrados,
    'manutencoes',
    'paginacaoManutencoes'
);
}

if(modulo === 'combustivel'){
        if (typeof window.atualizarSelectsFiltros === 'function') { try { window.atualizarSelectsFiltros(); } catch (e) {} }
        const filtradosComb = typeof obterCombustiveisFiltrados === 'function' ? obterCombustiveisFiltrados() : (db.combustivel || []);
        const dados = getDadosPaginadosCustom(obterCombustiveisFiltrados(true), 'combustivel');
        // O cupom anterior pode estar fora do filtro ou da página atual.
        const intervalosComb = typeof intervalosCombustivel === 'function'
            ? intervalosCombustivel(db.combustivel || []) : null;

        document.getElementById('listaCombustivel').innerHTML =
dados.map(c => {

    const litros = parseFloat(String(c.clitros).replace(',', '.')) || 0;
    const valor = parseFloat(String(c.cvalorlitro).replace(',', '.')) || 0;

    const total = litros * valor;

    const valorFormatado = valor.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });

    const totalFormatado = total.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });

    const realIndex = db.combustivel.indexOf(c);

    return `
    <tr>
        <td>${c.cveiculo}</td>
        <td>${formatarDataBR(c.cdata)}</td>
        <td>${c.ctipo}</td>

        <td>${c.ckm || '--'}</td>

        <td>${litros}L</td>

        <td>${valorFormatado}</td>

        <td><b>${totalFormatado}</b></td>

        <td>${typeof mediaPorAbastecimento === 'function' ? mediaPorAbastecimento(c, intervalosComb) : '--'}</td>

        <td>${c.cposto || '--'}</td>

        <td>
            <button class="btn-edit" onclick="editar('combustivel', ${realIndex})">✎</button>
            <button class="btn-del" onclick="deletar('combustivel', ${realIndex})">✕</button>
        </td>
    </tr>
    `;
}).join('');

        renderPaginacaoCustom(filtradosComb, 'combustivel', 'paginacaoCombustivel');
        const pagC = document.getElementById('paginacaoCombustivel'); if (pagC) pagC.style.display = '';
        const contC = document.getElementById('contFiltro_combustivel');
        if (contC) contC.textContent = filtradosComb.length !== (db.combustivel || []).length ? filtradosComb.length + ' registro(s) encontrado(s)' : '';
        if (window.FMCombustivelPrecos) window.FMCombustivelPrecos.atualizar();
    }

if(modulo=="motoristas"){

    renderMotoristas();

}

if(modulo === 'pneus'){

    carregarPneuSelects();

    const dados = getDadosPaginados('pneus');

    document.getElementById('listaPneus').innerHTML =

    dados.map(p=>{

        const realIndex = db.pneus.indexOf(p);

        return `
        <tr>

        <td>${p.pnumero}</td>
        <td>${p.pmarca}</td>
        <td>${p.pveiculo}</td>
        <td>${p.pkmrodado}</td>
        <td>${fmSeletorStatusManual('pneus', realIndex, p.pstatus, 'fm-status-pneu')}</td>
        <td>${p.pfornecedor}</td>

        <td>

        <button class="btn-edit"
        onclick="editar('pneus',${realIndex})">
        ✎
        </button>

        <button class="btn-del"
        onclick="deletar('pneus',${realIndex})">
        ✕
        </button>

        </td>

        </tr>
        `;

    }).join('');

    renderPaginacao('pneus','paginacaoPneus');

}

if(modulo === 'terceiros'){

    const dados = getTerceirosFiltrados();

    // ==========================
    // CARDS / INDICADORES
    // ==========================

    const totalTerceiros = dados.length;

    const fretesTer = t => (window.fmFretesDoTerceiro ? window.fmFretesDoTerceiro(t) : { qtd: 0, total: 0 });

    const totalContratacoes = dados.reduce((n, t) => n + fretesTer(t).qtd, 0);

    const valorTotalFretes = dados.reduce((total, t) => total + fretesTer(t).total, 0);

    // Atualiza os cards (caso existam)

    const cardTerceiros = document.getElementById("totalTerceiros");
    if(cardTerceiros){
        cardTerceiros.innerText = totalTerceiros;
    }

    const cardContratacoes = document.getElementById("totalContratacoes");
    if(cardContratacoes){
        cardContratacoes.innerText = totalContratacoes;
    }

    const cardFretes = document.getElementById("valorTotalFretes");
    if(cardFretes){
        cardFretes.innerText = valorTotalFretes.toLocaleString("pt-BR",{
            style:"currency",
            currency:"BRL"
        });
    }

    // ==========================
    // PAGINAÇÃO
    // ==========================

    const pagina = getDadosPaginadosCustom(
        dados,
        'terceiros'
    );

    // ==========================
    // TABELA
    // ==========================

    document.getElementById('listaTerceiros').innerHTML =
    pagina.map(t=>{

        const idx = db.terceiros.indexOf(t);

        return `
<tr>

<td class="num">${
    t.terdata
        ? new Date(t.terdata + 'T00:00:00').toLocaleDateString('pt-BR')
        : '--'
}</td>

<td class="col-nome" title="${t.ternome || ''}">${t.ternome || '--'}</td>

<td>${t.tertelmotorista || '--'}</td>

<td>${t.tercnpj || '--'}</td>

<td class="col-empresa" title="${t.terempresa || ''}">${t.terempresa || '--'}</td>

<td>${t.terantt || '--'}</td>

<td class="col-tipo" title="${t.tertipoveiculo || ''}">${t.tertipoveiculo || '--'}</td>

<td class="num">${t.terplaca || '--'}</td>

<td class="num">${t.terano || '--'}</td>

<td class="num">${t.tercarreta || '--'}</td>

<td class="num">${t.teranocarreta || '--'}</td>

<td class="col-nome" title="${t.terproprietario || ''}">${t.terproprietario || '--'}</td>

<td>${t.tertelefone || '--'}</td>

<td class="num">${t.terestado || '--'}</td>

<td class="col-cidade" title="${t.tercidade || ''}">${t.tercidade || '--'}</td>

<td class="col-observacao">${String(t.terobs || '--').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))}</td>

<td class="money">${t.terfrete || 'R$ 0,00'}</td>

<td class="num">${fmSeletorStatusManual('terceiros', idx, t.terstatus, 'fm-status-terceiro')}</td>

<td class="col-acoes">

<button class="btn-edit" title="Editar"
onclick="editar('terceiros',${idx})">
✎
</button>

<button class="btn-del" title="Excluir"
onclick="deletar('terceiros',${idx})">
✕
</button>

</td>

</tr>
`;

    }).join('');

    renderPaginacao(
        'terceiros',
        'paginacaoTerceiros'
    );

}

if(modulo==="saidaVeiculos"){

    carregarVeiculosSelect("svveiculo");
    carregarVeiculosSelect("filtroSVVeiculo");

    const dados = getSaidaVeiculosFiltrados();

    document.getElementById("listaSaidaVeiculos").innerHTML =

    getDadosPaginadosCustom(
        dados,
        "saidaVeiculos"
    )

    .map((s)=>{

        const real = db.saidaVeiculos.indexOf(s);

        // STATUS MANUAL
        const status = s.svstatus || "Em Viagem";

        return `
        <tr class="saida-veiculos-row">

            <td class="saida-veiculos-reserva">

                ${s.svnumeroreserva || "--"}

                <br>

                ${fmSeletorReservaSaida(real, s.svreserva)}

            </td>

            <td class="saida-veiculos-veiculo">

                ${s.svveiculo}

                ${
                    status === "Em Viagem"
                    ? '<span class="badge bg-danger ms-2">EM VIAGEM</span>'
                    : ''
                }

            </td>

            <td class="saida-veiculos-motorista">

                ${s.svmotorista || "--"}

            </td>

            <td class="saida-veiculos-data">

                ${formatarDataBR(s.svdataSaida)}

                <br>

                ${s.svhoraSaida || "--"}

            </td>

            <td class="saida-veiculos-data">

                ${
                    s.svdataChegada
                    ? formatarDataBR(s.svdataChegada)
                    : "--"
                }

                <br>

                ${s.svhoraChegada || "--"}

            </td>

            <td class="saida-veiculos-destino">

                ${s.svdestino || "--"}

            </td>

            <td class="fm-observacao-saida">

                ${observacaoSaidaVeiculo(s)}

            </td>

            <td class="saida-veiculos-status">
                ${fmSeletorStatusManual('saidaVeiculos', real, status, 'fm-status-saida')}
            </td>

           <td class="saida-veiculos-acoes">
    <div class="saida-veiculos-acoes-grupo" role="group" aria-label="Ações da saída">
    ${
        usuarioLogado.tipo === "admin" ||
        s.criadoPor === usuarioLogado.usuario
        ?
        `
        <button
            type="button"
            title="Editar saída"
            aria-label="Editar saída"
            class="btn-edit"
            onclick="editar('saidaVeiculos',${real})">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5M4 20l4-1L20 7a3.5 3.5 0 0 0-5-5L3 14l-1 7 6-2"/></svg>
            <span>Editar</span>
        </button>
        `
        : ""
    }

    ${
        usuarioLogado.tipo === "admin"
        ?
        `
        <button
            type="button"
            title="Excluir saída"
            aria-label="Excluir saída"
            class="btn-del"
            onclick="deletar('saidaVeiculos',${real})">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>
        </button>
        ${s.svreserva === "Reservado" && s.svstatus === "Em Viagem" && !s.dataSaidaReal && !s.saidaRealEm ? `
        <button
            type="button"
            title="Cancelar saída e reserva vinculada"
            aria-label="Cancelar saída e reserva vinculada"
            class="saida-veiculos-btn-cancelar"
            data-cancelar-saida="${real}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/></svg>
            <span>Cancelar</span>
        </button>` : ""}
        `
        : ""
    }
    </div>
</td>
        </tr>

        `;

    })

    .join("");

    renderPaginacaoCustom(
        dados,
        "saidaVeiculos",
        "paginacaoSaidaVeiculos"
    );

}

    if(modulo === 'multas'){

    // só carrega se ainda estiver vazio
    if(document.getElementById('filtroMuVeiculo').options.length <= 1){
        carregarVeiculosSelect('filtroMuVeiculo');
    }

    if(document.getElementById('filtroMuMotorista').options.length <= 1){
        carregarMotoristasSelect('filtroMuMotorista');
    }

    const filtrados = getMultasFiltradas();

    // Mantém a lista no fim até a primeira leitura confirmada na tela de Multas.
    if (!paginaInicialMultasDefinida && window.fmModuloVisivel('multas')) {
        PAGINACAO.paginas.multas = Math.max(1, Math.ceil(filtrados.length / PAGINACAO.itensPorPagina));
        paginaInicialMultasDefinida = window.fmModuloCarregado('multas');
    }

// TOTAL DE MULTAS
document.getElementById('quantidadeMultas').innerText =
filtrados.length;

// TOTAL EM VALOR
const total = calcularTotalMultas(filtrados);

document.getElementById('totalMultas').innerText =
'Total: ' + floatParaMoeda(total);

const dados = getDadosPaginadosCustom(filtrados, 'multas');

        document.getElementById('listaMultas').innerHTML =
        dados.map((mu,i)=>{
            const realIndex = db.multas.indexOf(mu);
            return `
            <tr>
            <td>${mu.muveiculo || mu.veiculo || '--'}</td>
            <td>${mu.mumotorista || mu.motorista || '--'}</td>
            <td>${mu.muinfracao || '--'}</td>
            <td><b>${mu.muait || mu.ait || '---'}</b></td>
            <td>${mu.murenainf || '--'}</td>
            <td>${formatarDataBR(mu.mudata || mu.data)}</td>
            <td class="multas-col-vencimento">${formatarDataBR(mu.muvenc || mu.vencimento)}</td>
            <td><b>${mu.muvalor || mu.valor || '--'}</b></td>
            <td>${fmSeletorStatusManual('multas', realIndex, mu.mustatus, 'fm-status-multa')}</td>
<td class="multas-col-sim-nao">
    <span class="badge ${
        (mu.muindicacao || "Não") === "Sim"
            ? "bg-success"
            : "bg-secondary"
    }">
        ${mu.muindicacao || "Não"}
    </span>
</td>
<td class="multas-col-sim-nao">
    <span class="badge ${mu.mucobrarmotorista === 'Sim' ? 'bg-success' : 'bg-secondary'}">
        ${mu.mucobrarmotorista === 'Sim' ? 'Sim' : 'Não'}
    </span>
</td>
            <td class="multas-col-obs">${mu.muobs || '--'}</td>
            <td>
            <button class="btn-edit" onclick="editar('multas',${realIndex})">✎</button>
            <button class="btn-del" onclick="deletar('multas',${realIndex})">✕</button>
            </td>
            </tr>
            `;
        }).join('');

        renderPaginacaoCustom(filtrados, 'multas','paginacaoMultas');
    }
}

// ==========================
// HOOK GLOBAL
// ==========================

function ativarPaginacao(){

    const modulos = [
        "veiculos",
        "motoristas",
        "multas",
        "fornecedores",
        "manutencoes",
        "combustivel",
        "pneus",
        "estoque"
    ];

    modulos.forEach(mod => {

        const paginaSalva = Number(
            localStorage.getItem("pagina_" + mod)
        );

        if (paginaSalva > 0) {
            PAGINACAO.paginas[mod] = paginaSalva;
        } else {
            irParaUltimaPagina(mod);
        }

    });

    modulos.forEach(mod => renderModulo(mod));
}

document.addEventListener('DOMContentLoaded', () => {
    if (typeof atualizarResumoCombustivel === 'function') {
        atualizarResumoCombustivel();
    }
});

window.addEventListener('load', () => {
    if (typeof atualizarResumoCombustivel === 'function') {
        atualizarResumoCombustivel();
    }
});

function carregarMotoristasSelect(id){

    const select =
        document.getElementById(id);

    if(!select) return;

    select.innerHTML =
        '<option value="">Motorista</option>';

    if(
        !db ||
        !Array.isArray(db.motoristas)
    ) return;

    db.motoristas.forEach(m => {

        console.log(m);

        // pega qualquer campo possível
        const nome =
            m.motNome ||
            m.nome ||
            m.motorista ||
            m.mnome ||
            '';

        if(nome.trim() === '') return;

        select.innerHTML += `
            <option value="${nome}">
                ${nome}
            </option>
        `;
    });
}

function limparFiltroManutencoes(){

    const filtrosBusca = ['filtroManVeiculo', 'filtroManFornecedor'];

    [
    ...filtrosBusca,
    'filtroManDataIni',
    'filtroManDataFim',
    'filtroManValorMin',
    'filtroManValorMax',
    'filtroManKmMin',
    'filtroManKmMax',
    'filtroManNF',
    'filtroManServico',
    'filtroManTipo'
    ].forEach(id => {

        const el = document.getElementById(id);

        if(el) el.value = '';

    });

    window.fmSincronizarValoresBuscasCadastro?.(filtrosBusca);

    PAGINACAO.paginas['manutencoes'] =
        paginaAnteriorManutencao || 1;

    renderModulo('manutencoes');
}

function renderPaginacaoCustom(lista, modulo, containerId){

    const total = lista.length;

    const totalPaginas = Math.max(
        1,
        Math.ceil(total / PAGINACAO.itensPorPagina)
    );

    const pagina = PAGINACAO.paginas[modulo] || 1;

    const container = document.getElementById(containerId);

    if(!container) return;

    container.innerHTML = `

<div class="paginacao-global">

    <button
        ${pagina === 1 ? "disabled" : ""}
        onclick="
            PAGINACAO.paginas['${modulo}']=1;
            renderModulo('${modulo}');
        ">
        << Primeira
    </button>

    <button
        ${pagina === 1 ? "disabled" : ""}
        onclick="mudarPagina('${modulo}',-1)">
        < Anterior
    </button>

    <div class="pagina-info">
        Página ${pagina} de ${totalPaginas}
    </div>

    <button
        ${pagina === totalPaginas ? "disabled" : ""}
        onclick="mudarPagina('${modulo}',1)">
        Próxima >
    </button>

    <button
        ${pagina === totalPaginas ? "disabled" : ""}
        onclick="
            PAGINACAO.paginas['${modulo}']=${totalPaginas};
            renderModulo('${modulo}');
        ">
        Última >>
    </button>

</div>

`;

}

function carregarFornecedoresSelect(id){

    const select =
    document.getElementById(id);

    if(!select) return;

    const atual = select.value;

    select.innerHTML =
    '<option value="">Todos Fornecedores</option>';

    (db.fornecedores || []).forEach(f=>{

        const valor = f.fnome;

        select.innerHTML += `
        <option value="${valor}">
            ${valor}
        </option>
        `;

    });

    select.value = atual;

}

function calcularTotalMultas(lista) {
    let total = 0;

    lista.forEach(mu => {
        const valor = moedaParaFloat(mu.muvalor || mu.valor);
        total += valor;
    });

    return total;
}

function getTerceirosFiltrados(){

    let dados = [...db.terceiros];

    const motorista =
    document.getElementById('filtroTerMotorista')?.value.toLowerCase() || '';

    const empresa =
    document.getElementById('filtroTerEmpresa')?.value.toLowerCase() || '';

    const placa =
    document.getElementById('filtroTerPlaca')?.value.toLowerCase() || '';

    const status =
    document.getElementById('filtroTerStatus')?.value || '';

    const estado =
    document.getElementById('filtroTerEstado')?.value || '';

    const cidade =
    document.getElementById('filtroTerCidade')?.value || '';

    const dataInicial =
    document.getElementById('filtroTerDataInicial')?.value || '';

    const dataFinal =
    document.getElementById('filtroTerDataFinal')?.value || '';

    return dados.filter(t => {

        return (

            (!motorista ||
            ((t.ternome || '') + ' ' + (t.terproprietario || ''))
            .toLowerCase()
            .includes(motorista))

            &&

            (!empresa ||
            (t.terempresa || '')
            .toLowerCase()
            .includes(empresa))

            &&

            (!placa ||
            (t.terplaca || '')
            .toLowerCase()
            .includes(placa))

            &&

            (!status ||
            t.terstatus === status)

            &&

            (!estado ||
            (t.terestado || '') === estado)

            &&

            (!cidade ||
            (t.tercidade || '') === cidade)

            &&

            (!dataInicial ||
            (t.terdata && t.terdata >= dataInicial))

            &&

            (!dataFinal ||
            (t.terdata && t.terdata <= dataFinal))

        );

    });

}

function aplicarFiltroTerceiros(){

PAGINACAO.paginas['terceiros'] = 1;

renderModulo('terceiros');

}

function limparFiltroTerceiros(){

    [
        'filtroTerMotorista',
        'filtroTerEmpresa',
        'filtroTerPlaca',
        'filtroTerStatus',
        'filtroTerEstado',
        'filtroTerCidade',
        'filtroTerDataInicial',
        'filtroTerDataFinal'
    ].forEach(id => {

        const el = document.getElementById(id);

        if(el){
            el.value = '';
        }

    });

    PAGINACAO.paginas['terceiros'] = 1;

    renderModulo('terceiros');

}

function getAlertasPaginados(alertas){

    const pagina = obterPaginaCustom("alertas", alertas.length);

    const inicio = (pagina - 1) * PAGINACAO.itensPorPagina;

    const fim = inicio + PAGINACAO.itensPorPagina;

    return alertas.slice(inicio, fim);

}

function renderPaginacaoAlertas(total){

    const totalPaginas = Math.max(
        1,
        Math.ceil(total / PAGINACAO.itensPorPagina)
    );

    const pagina = obterPaginaCustom("alertas", total);

    document.getElementById("paginacaoAlertas").innerHTML = `

<div class="d-flex justify-content-center align-items-center gap-2 mt-3">

<button class="btn btn-sm btn-secondary"

onclick="irPrimeiraPaginaAlertas()"

${pagina==1?"disabled":""}>

«

</button>

<button class="btn btn-sm btn-secondary"

onclick="mudarPaginaAlertas(-1)"

${pagina==1?"disabled":""}>

‹

</button>

<span>

Página ${pagina} de ${totalPaginas}

</span>

<button class="btn btn-sm btn-secondary"

onclick="mudarPaginaAlertas(1)"

${pagina==totalPaginas?"disabled":""}>

›

</button>

<button class="btn btn-sm btn-secondary"

onclick="irUltimaPaginaAlertas(${total})"

${pagina==totalPaginas?"disabled":""}>

»

</button>

</div>

`;

}

function mudarPaginaAlertas(direcao){

    let pagina = obterPaginaCustom("alertas", window.totalAlertas);

    pagina += direcao;

    const totalPaginas = Math.max(
        1,
        Math.ceil(window.totalAlertas / PAGINACAO.itensPorPagina)
    );

    if(pagina<1) pagina=1;

    if(pagina>totalPaginas) pagina=totalPaginas;

    PAGINACAO.paginas.alertas = pagina;

    renderDashboard();

}

function irPrimeiraPaginaAlertas(){

    PAGINACAO.paginas.alertas = 1;

    renderDashboard();

}

function irUltimaPaginaAlertas(total){

    PAGINACAO.paginas.alertas = Math.max(
        1,
        Math.ceil(total / PAGINACAO.itensPorPagina)
    );

    renderDashboard();

}

