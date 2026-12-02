// Backup no navegador: exportar (compartilhar ou baixar) e ler o arquivo escolhido.

import { textoBackup, nomeArquivoBackup } from './dados.js';
import { hojeLocal } from './datas.js';

const TAMANHO_MAXIMO = 5 * 1024 * 1024;

function baixar(texto, nome) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Exporta o backup. Devolve true se concluiu, false se o usuário cancelou. */
export async function exportarBackup(dados) {
  const texto = textoBackup(dados, new Date().toISOString());
  const nome = nomeArquivoBackup(hojeLocal());

  if (navigator.share && navigator.canShare) {
    for (const tipo of ['application/json', 'text/plain']) {
      const arquivo = new File([texto], nome, { type: tipo });
      if (!navigator.canShare({ files: [arquivo] })) continue;
      try {
        await navigator.share({ files: [arquivo] });
        return true;
      } catch (erro) {
        if (erro.name === 'AbortError') return false;
        break; // outro erro: tenta baixar
      }
    }
  }
  baixar(texto, nome);
  return true;
}

/** Exporta e, se deu certo, grava a data do backup. */
export async function fazerBackup(ctx) {
  const ok = await exportarBackup(ctx.dados);
  if (ok) {
    ctx.alterar((d) => {
      d.ultimoBackup = new Date().toISOString();
    });
  }
  return ok;
}

/** Abre o seletor de arquivos e devolve o texto do arquivo escolhido (ou null). */
export function escolherArquivoTexto() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; // sem "accept": o iOS acinzenta arquivos .json com alguns filtros
    input.hidden = true;
    const terminar = (valor) => {
      input.remove();
      resolve(valor);
    };
    input.addEventListener('change', async () => {
      const arquivo = input.files?.[0];
      if (!arquivo) return terminar(null);
      if (arquivo.size > TAMANHO_MAXIMO) return terminar('');
      try {
        terminar(await arquivo.text());
      } catch {
        terminar('');
      }
    });
    input.addEventListener('cancel', () => terminar(null));
    document.body.append(input);
    input.click();
  });
}
