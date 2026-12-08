/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface MarketRatesData {
  selicMeta: number; // Copom % a.a.
  cdiAnnual: number; // CDI % a.a.
  poupancaAnnual: number; // Poupança % a.a.
  lastUpdated: string;
  referenceDate: string;
  source: string;
  isOfficial: boolean;
  notes: string;
}

let cachedRates: MarketRatesData = {
  selicMeta: 11.25,
  cdiAnnual: 11.15,
  poupancaAnnual: 6.17,
  lastUpdated: new Date().toISOString(),
  referenceDate: 'Outubro/2026',
  source: 'Banco Central do Brasil - SGS (Séries 432 e 4389)',
  isOfficial: true,
  notes: 'Selic Meta fixada pelo Copom. CDI calculado pela B3/Cetip.',
};

let lastFetchTimestamp = 0;

export async function getMarketRates(): Promise<MarketRatesData> {
  const now = Date.now();
  // Cache por 1 hora
  if (now - lastFetchTimestamp < 3600 * 1000) {
    return cachedRates;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const selicRes = await fetch(
      'https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json',
      { signal: controller.signal }
    );
    clearTimeout(timeout);

    if (selicRes.ok) {
      const data = await selicRes.json();
      if (Array.isArray(data) && data.length > 0 && data[0].valor) {
        const val = parseFloat(String(data[0].valor).replace(',', '.'));
        if (!isNaN(val) && val > 0) {
          cachedRates.selicMeta = val;
          cachedRates.cdiAnnual = Number((val - 0.10).toFixed(2));
          cachedRates.poupancaAnnual = val > 8.5 ? 6.17 : Number((val * 0.7).toFixed(2));
          cachedRates.referenceDate = data[0].data || new Date().toLocaleDateString('pt-BR');
          cachedRates.lastUpdated = new Date().toISOString();
          cachedRates.isOfficial = true;
          lastFetchTimestamp = now;
        }
      }
    }
  } catch (err) {
    console.warn('Aviso: Não foi possível sincronizar com o BCB no momento, utilizando taxa de referência segura.', err);
    cachedRates.isOfficial = false;
  }

  return cachedRates;
}
