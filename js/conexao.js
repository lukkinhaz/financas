// Conexão com o servidor do "Buscar do banco": endereço e código de acesso.
// Fica numa chave separada só neste aparelho (não vai para o backup, que é um arquivo que pode circular).

const CHAVE = 'financas.banco';
const TEMPO_LIMITE_MS = 45000;

/** Confere o endereço digitado. Devolve o endereço limpo (sem / no fim) ou null. */
export function enderecoValido(texto) {
  let u;
  try {
    u = new URL(String(texto ?? '').trim());
  } catch {
    return null;
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
  if (u.username || u.password || u.search || u.hash) return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

export function codigoValido(texto) {
  return typeof texto === 'string' && texto.length >= 12 && texto.length <= 200;
}

export function lerConexao(storage = globalThis.localStorage) {
  try {
    const c = JSON.parse(storage.getItem(CHAVE) ?? 'null');
    if (c && enderecoValido(c.endereco) && codigoValido(c.codigo)) return c;
  } catch {
    // sem conexão salva (ou ilegível)
  }
  return null;
}

export function salvarConexao(conexao, storage = globalThis.localStorage) {
  try {
    if (conexao) storage.setItem(CHAVE, JSON.stringify({ endereco: conexao.endereco, codigo: conexao.codigo }));
    else storage.removeItem(CHAVE);
    return true;
  } catch {
    return false;
  }
}

/** Chama o servidor. Devolve { ok: true, corpo } ou { ok: false, erro } com texto para o usuário. */
export async function chamarServidor(conexao, caminho, fetcher = globalThis.fetch) {
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
  try {
    const r = await fetcher(`${conexao.endereco}${caminho}`, {
      headers: { Authorization: `Bearer ${conexao.codigo}` },
      cache: 'no-store',
      signal: controle.signal,
    });
    let corpo = null;
    try {
      corpo = await r.json();
    } catch {
      corpo = null;
    }
    if (r.ok && corpo) return { ok: true, corpo };
    if (r.status === 401) return { ok: false, erro: 'Código de acesso incorreto.' };
    if (r.status === 403) return { ok: false, erro: 'O servidor não aceita chamadas deste endereço do app.' };
    const doServidor = typeof corpo?.erro === 'string' ? corpo.erro.slice(0, 200) : null;
    return { ok: false, erro: doServidor ?? `O servidor respondeu com erro (${r.status}).` };
  } catch (e) {
    if (e?.name === 'AbortError') return { ok: false, erro: 'O servidor demorou demais para responder. Tente de novo.' };
    return { ok: false, erro: 'Não foi possível falar com o servidor. Confira a internet e o endereço.' };
  } finally {
    clearTimeout(relogio);
  }
}
