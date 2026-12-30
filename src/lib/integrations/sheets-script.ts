import { BRAND } from '@/lib/brand'
/**
 * Google Sheets → Metawox without any Google app review (roadmap #28):
 * a small Apps Script the customer pastes into their sheet. Every minute
 * it posts rows added since the last run to their incoming webhook, one
 * JSON object per row keyed by the header row. Works for Google Forms
 * response sheets too.
 */
export function sheetsScript(webhookUrl: string, sheetName = ''): string {
  const url = JSON.stringify(webhookUrl)
  const sheet = JSON.stringify(sheetName)
  return `// ${BRAND.name}: send new rows of this sheet to WhatsApp.
// 1. Extensions > Apps Script, paste this, click Save.
// 2. Pick "setup" in the function list and click Run (allow access once).
// New rows are sent every minute. Rows already in the sheet are skipped.

const METAWOX_URL = ${url};
const SHEET_NAME = ${sheet}; // leave empty for the first sheet

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
}

function setup() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'sendNewRows'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  PropertiesService.getScriptProperties().setProperty('lastRow', String(getSheet_().getLastRow()));
  ScriptApp.newTrigger('sendNewRows').timeBased().everyMinutes(1).create();
}

function sendNewRows() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const sheet = getSheet_();
    const props = PropertiesService.getScriptProperties();
    const last = Number(props.getProperty('lastRow') || '1');
    const end = sheet.getLastRow();
    if (end <= last) return;
    const width = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, width).getDisplayValues()[0];
    const rows = sheet.getRange(last + 1, 1, end - last, width).getDisplayValues();
    for (let i = 0; i < rows.length; i++) {
      const data = { sheet: sheet.getName(), row: last + 1 + i };
      headers.forEach(function (h, c) { if (h) data[h] = rows[i][c]; });
      const res = UrlFetchApp.fetch(METAWOX_URL, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify(data),
        muteHttpExceptions: true,
      });
      // Stop on a server problem so the row is tried again next minute.
      if (res.getResponseCode() >= 500 || res.getResponseCode() === 429) break;
      props.setProperty('lastRow', String(last + 1 + i));
    }
  } finally {
    lock.releaseLock();
  }
}
`
}
