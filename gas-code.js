// 구글 Apps Script에 붙여넣을 코드. 앱의 "연결" 창에 있는 [스크립트 코드 복사] 버튼이 이 내용을 복사한다.
const GAS_CODE = String.raw`/**
 * 내 기쁨 모아 - 저장용 스크립트
 * 1. 위쪽 함수 목록에서 setup을 고르고 [실행]을 누르면 아래 실행 로그에 비밀키가 나옵니다.
 * 2. [배포] > [새 배포] > 웹 앱: 실행 계정 "나", 액세스 권한 "모든 사용자"
 * 3. 웹 앱 URL과 비밀키를 앱의 연결 창에 넣습니다.
 */
const SHEET_NAME = '기록';
const HEAD = ['종류', '날짜', '내용', '적은 시각', 'id', '앱 저장용 (고치지 마세요)'];

function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('구글 시트의 [확장 프로그램] > [Apps Script]에서 열어 주세요.');
  let sheet = book.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = book.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
    sheet.setFrozenRows(1);
  }
  const props = PropertiesService.getScriptProperties();
  props.setProperty('BOOK', book.getId());
  if (!props.getProperty('JAR')) props.setProperty('JAR', Utilities.getUuid());
  if (!props.getProperty('KEY')) props.setProperty('KEY', makeKey());
  Logger.log('비밀키: ' + props.getProperty('KEY'));
}

// 비밀키가 알려졌을 때 실행하면 새 키로 바뀝니다. 앱에도 새 키를 다시 넣어야 합니다.
function changeKey() {
  const key = makeKey();
  PropertiesService.getScriptProperties().setProperty('KEY', key);
  Logger.log('새 비밀키: ' + key);
}

function makeKey() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 20);
}

function doGet() {
  return reply({ ok: true, message: '배포가 되었어요. 이 주소를 앱의 연결 창에 넣어 주세요.' });
}

function doPost(e) {
  let lock = null;
  try {
    const props = PropertiesService.getScriptProperties();
    const key = props.getProperty('KEY');
    if (!key) return reply({ ok: false, error: 'setup' });
    const req = JSON.parse(e.postData.contents);
    if (req.key !== key) return reply({ ok: false, error: 'key' });

    lock = LockService.getScriptLock();
    lock.waitLock(20000);
    const sheet = SpreadsheetApp.openById(props.getProperty('BOOK')).getSheetByName(SHEET_NAME);
    if (!sheet) return reply({ ok: false, error: 'setup' });
    return reply({ ok: true, jar: props.getProperty('JAR'), items: sync(sheet, req.ops || []) });
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message || err) });
  } finally {
    if (lock) lock.releaseLock();
  }
}

// 추가와 삭제를 반영하고 전체 기록을 돌려준다. 같은 요청이 두 번 와도 결과는 같다.
function sync(sheet, ops) {
  const last = sheet.getLastRow();
  const rows = last > 1 ? sheet.getRange(2, 1, last - 1, HEAD.length).getValues() : [];
  const saved = {};
  rows.forEach(function (row, i) { if (row[4]) saved[row[4]] = i + 2; });

  const adding = {}, removing = {};
  ops.forEach(function (op) {
    if (op.op === 'add') {
      const item = clean(op.item);
      if (!saved[item.id]) adding[item.id] = item;
    } else if (op.op === 'remove') {
      delete adding[op.id];
      if (saved[op.id]) removing[op.id] = saved[op.id];
    }
  });

  const items = [];
  rows.forEach(function (row) {
    if (!row[4] || removing[row[4]]) return;
    try { items.push(JSON.parse(row[5])); } catch (err) { /* 손으로 고쳐 깨진 줄은 건너뛴다 */ }
  });
  const added = Object.keys(adding).map(function (id) { return adding[id]; });

  // 더하기를 먼저 하고 지우기는 아래쪽 줄부터 해야 줄 번호가 밀리지 않는다
  if (added.length) {
    sheet.getRange(last + 1, 1, added.length, HEAD.length).setValues(added.map(function (it) {
      return [it.type === 'star' ? '별' : '구긴 종이', "'" + it.date, "'" + it.text, "'" + it.createdAt, it.id, JSON.stringify(it)];
    }));
  }
  Object.keys(removing).map(function (id) { return removing[id]; })
    .sort(function (a, b) { return b - a; })
    .forEach(function (row) { sheet.deleteRow(row); });
  return items.concat(added);
}

function clean(item) {
  const ok = item && /^[a-z0-9]{6,40}$/.test(item.id) && (item.type === 'star' || item.type === 'crumple') &&
    /^\d{4}-\d{2}-\d{2}$/.test(item.date) && typeof item.text === 'string' && item.text && item.text.length <= 2000;
  if (!ok) throw new Error('기록 형식이 맞지 않아요');
  const out = { id: item.id, type: item.type, date: item.date, text: item.text, createdAt: String(item.createdAt || '').slice(0, 30) };
  if (item.type === 'star') {
    out.color = String(item.color).slice(0, 20);
    out.pattern = String(item.pattern).slice(0, 20);
    out.shared = item.shared === true;
  }
  return out;
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
`;
