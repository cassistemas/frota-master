/* Armazenamento dos lançamentos de Custos no Firestore. A raiz continua sendo
   frota/custos; os segmentos são documentos irmãos, sob as mesmas regras. */
(function (raiz) {
    'use strict';
    var LIMITE_TEXTO = 650000;
    var MAX_PARTES = 12; // Mantém a operação atômica abaixo de 10 MiB.
    function erro(codigo) {
        return Object.assign(new Error('Não foi possível acessar os lançamentos de Custos.'), { code: codigo });
    }
    function parte(ref, i) { return ref.parent.doc('custos_parte_' + (i + 1)); }
    function blocos(texto) {
        var lista = [], inicio = 0, bytes = 0;
        for (var i = 0; i < texto.length;) {
            var ponto = texto.codePointAt(i);
            var tamanho = ponto < 128 ? 1 : ponto < 2048 ? 2 : ponto < 65536 ? 3 : 4;
            if (bytes + tamanho > LIMITE_TEXTO) {
                lista.push(texto.slice(inicio, i));
                inicio = i;
                bytes = 0;
            }
            bytes += tamanho;
            i += ponto > 65535 ? 2 : 1;
        }
        lista.push(texto.slice(inicio));
        if (lista.length > MAX_PARTES) throw erro('custos-limite');
        return lista;
    }
    async function ler(ref, doc, obter) {
        var dados = doc.exists ? doc.data() || {} : {};
        var manifesto = dados.custosPartes;
        if (!manifesto) {
            var lista = doc.exists ? dados.dados : [];
            if (!Array.isArray(lista)) throw erro('custos-leitura');
            return { lista: lista, partes: 0 };
        }
        if (!Number.isInteger(manifesto.total) || manifesto.total < 1 || manifesto.total > MAX_PARTES) throw erro('custos-leitura');
        var docs = await Promise.all(Array.from({ length: manifesto.total }, function (_, i) { return obter(parte(ref, i)); }));
        var textos = docs.map(function (d) {
            var p = d.exists && d.data();
            if (!p || p.versao !== manifesto.versao || typeof p.texto !== 'string') throw erro('custos-leitura');
            return p.texto;
        });
        var listaCompleta;
        try { listaCompleta = JSON.parse(textos.join('')); }
        catch (e) { throw erro('custos-leitura'); }
        if (!Array.isArray(listaCompleta)) throw erro('custos-leitura');
        return { lista: listaCompleta, partes: manifesto.total };
    }
    async function lerTransacao(tx, ref) {
        return ler(ref, await tx.get(ref), function (p) { return tx.get(p); });
    }
    function gravar(tx, ref, anterior, lista, atualizadoEm) {
        var textos = blocos(JSON.stringify(lista));
        var versao = String(Date.now()) + '-' + Math.random().toString(36).slice(2);
        textos.forEach(function (texto, i) { tx.set(parte(ref, i), { versao: versao, texto: texto }); });
        for (var i = textos.length; i < anterior.partes; i++) tx.delete(parte(ref, i));
        tx.set(ref, { dados: [], custosPartes: { total: textos.length, versao: versao }, atualizadoEm: atualizadoEm }, { merge: true });
    }
    function chave(registro) { return String(registro && (registro.id || registro._rid) || JSON.stringify(registro)); }
    // Aplica só as alterações feitas neste navegador, sem remover inclusões
    // confirmadas por outra sessão depois da última leitura local.
    function conciliar(base, pretendidos, remotos) {
        if (!Array.isArray(base)) return pretendidos;
        var antes = new Map(base.map(function (r) { return [chave(r), JSON.stringify(r)]; }));
        var depois = new Map(pretendidos.map(function (r) { return [chave(r), r]; }));
        var remotosPorChave = new Map(remotos.map(function (r) { return [chave(r), r]; }));
        var preservados = remotos.filter(function (r) { return !antes.has(chave(r)) && !depois.has(chave(r)); });
        return pretendidos.reduce(function (lista, r) {
            var id = chave(r);
            if (antes.get(id) !== JSON.stringify(r)) lista.push(r);
            else if (remotosPorChave.has(id)) lista.push(remotosPorChave.get(id));
            return lista;
        }, []).concat(preservados);
    }
    function salvar(banco, payload, base, pre) {
        var frota = banco.collection('frota'), ref = frota.doc('custos');
        return banco.runTransaction(async function (tx) {
            var atual = await lerTransacao(tx, ref);
            var lista = conciliar(base, payload.dados, atual.lista);
            gravar(tx, ref, atual, lista, payload.atualizadoEm);
            if (pre) tx.set(frota.doc('preLancamentos'), pre, { merge: true });
            return lista;
        });
    }
    raiz.FMCustosBanco = { ler: ler, lerTransacao: lerTransacao, gravar: gravar, salvar: salvar };
})(typeof window === 'undefined' ? globalThis : window);
