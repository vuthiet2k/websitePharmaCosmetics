/**
 * Booking GAS — Lịch hẹn tư vấn Pharma Cosmetics (dự án Apps Script ĐỘC LẬP, 03/12/2026).
 *
 * Vì sao tách riêng: chủ dự án yêu cầu một kho lịch hẹn riêng, không dùng chung Sheet/URL/Script Property với
 * crm-gas/ hay mops-gas/. Form trang /dat-lich-tu-van gửi song song: GAS này + form Liên hệ Sapo (email cửa hàng như cũ)
 * ⇒ GAS lỗi / chưa cài thì vẫn không mất lịch.
 *
 * Nguyên tắc:
 * - Endpoint công khai ⇒ CHỈ NHẬN lịch, KHÔNG BAO GIỜ trả dữ liệu khách ra ngoài.
 * - Chống spam: 1 SĐT tối đa 3 lần / 10 phút; trùng submission_id (khách bấm 2 lần) ⇒ bỏ qua, vẫn trả ok.
 * - Không chặn trùng khung giờ (chủ dự án: «chưa cần») — nhân viên gọi xác nhận, cập nhật cột «Trạng thái».
 * - Email: báo cửa hàng (BOOKING_NOTIFY_EMAIL) + xác nhận cho khách («đã nhận yêu cầu», KHÔNG cam kết giờ).
 *
 * Script Properties:
 *   BOOKING_SPREADSHEET_ID  — do setupBookingSpreadsheet() tự ghi.
 *   BOOKING_NOTIFY_EMAIL    — email nhận báo lịch mới (nhiều email cách nhau dấu phẩy). Trống ⇒ không gửi.
 *   BOOKING_CUSTOMER_EMAIL  — "off" để tắt email xác nhận cho khách (mặc định bật).
 *   BOOKING_STORE_NAME      — tên hiển thị trong email (mặc định "Pharma Cosmetics").
 *   BOOKING_HOTLINE         — hotline in trong email khách (tuỳ chọn).
 */

var BOOKING_VERSION = '1.0.0';
var BOOKING_SHEET = 'Lich_hen';
var BOOKING_LOG_SHEET = 'Nhat_ky';
var BOOKING_HEADERS = [
  'Mã lịch', 'Thời điểm gửi', 'Họ tên', 'SĐT', 'Email', 'Chi nhánh', 'Ngày đến', 'Khung giờ',
  'Dịch vụ', 'Ghi chú của khách', 'Nguồn', 'Trang gửi', 'Trạng thái', 'Nhân viên phụ trách', 'Ghi chú nội bộ'
];
var BOOKING_STATUSES = ['Mới', 'Đã gọi', 'Đã xác nhận', 'Đã đến', 'Huỷ'];
var BOOKING_RATE_MAX = 3;
var BOOKING_RATE_WINDOW_SEC = 600;

/* ───────────── Web app ───────────── */

function doGet() {
  // Chỉ trả trạng thái sống — không trả dữ liệu.
  return bookingJson_({ ok: true, service: 'booking', version: BOOKING_VERSION });
}

function doPost(e) {
  var id = bookingId_();
  try {
    var p = bookingReadPayload_(e);
    if (String(p.action || '') !== 'create_booking') return bookingJson_({ ok: false, error: 'Hành động không hợp lệ' });
    return bookingCreate_(p, id);
  } catch (err) {
    bookingLog_(id, 'error', String(err && err.message || err));
    return bookingJson_({ ok: false, error: String(err && err.message || err) });
  }
}

/* ───────────── Cài đặt (chạy tay 1 lần) ───────────── */

/** Tạo Google Sheet «Lịch hẹn tư vấn» MỚI (2 tab) và lưu ID vào Script Properties. Chạy lại không tạo trùng. */
function setupBookingSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var existing = props.getProperty('BOOKING_SPREADSHEET_ID');
  if (existing) {
    try { SpreadsheetApp.openById(existing); Logger.log('Đã có Sheet: https://docs.google.com/spreadsheets/d/' + existing); return existing; } catch (e) {}
  }
  var ss = SpreadsheetApp.create('Pharma Cosmetics — Lịch hẹn tư vấn');
  var sh = ss.getSheets()[0];
  sh.setName(BOOKING_SHEET);
  sh.getRange(1, 1, 1, BOOKING_HEADERS.length).setValues([BOOKING_HEADERS]).setFontWeight('bold').setBackground('#3CB371').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
  var statusCol = BOOKING_HEADERS.indexOf('Trạng thái') + 1;
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(BOOKING_STATUSES, true).setAllowInvalid(false).build();
  sh.getRange(2, statusCol, 5000, 1).setDataValidation(rule);
  sh.getRange(2, 4, 5000, 1).setNumberFormat('@'); // SĐT giữ số 0 đầu
  var log = ss.insertSheet(BOOKING_LOG_SHEET);
  log.getRange(1, 1, 1, 4).setValues([['Thời điểm', 'Mã yêu cầu', 'Loại', 'Nội dung']]).setFontWeight('bold');
  log.setFrozenRows(1);
  props.setProperty('BOOKING_SPREADSHEET_ID', ss.getId());
  Logger.log('Đã tạo Sheet: ' + ss.getUrl());
  return ss.getId();
}

/** Gửi thử 1 lịch giả để kiểm email + Sheet (chạy tay trong trình soạn GAS). Xoá dòng thử sau khi kiểm. */
function testBooking() {
  return bookingCreate_({
    action: 'create_booking', submission_id: 'test-' + Date.now(), consent: true,
    name: 'Khách Thử', phone: '0900000000', email: Session.getEffectiveUser().getEmail(),
    branch: 'Chi nhánh thử', date: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd'),
    slot: '09:00 - 10:00', service: 'Tư vấn thử', note: 'Dòng thử — xoá được', page: 'testBooking()'
  }, bookingId_()).getContent();
}

/* ───────────── Xử lý ───────────── */

function bookingCreate_(p, reqId) {
  if (p.consent !== true) throw new Error('Thiếu đồng ý gửi thông tin');
  if (String(p.website || '').trim()) return bookingJson_({ ok: true }); // bẫy bot (ô ẩn)

  var d = {
    name: bookingClean_(p.name, 120),
    phone: bookingPhone_(p.phone),
    email: bookingClean_(p.email, 160).toLowerCase(),
    branch: bookingClean_(p.branch, 200),
    date: bookingClean_(p.date, 20),
    slot: bookingClean_(p.slot, 60),
    service: bookingClean_(p.service, 200),
    note: bookingClean_(p.note, 2000),
    source: bookingClean_(p.source || 'Trang Đặt lịch tư vấn', 120),
    page: bookingClean_(p.page, 300),
    sid: bookingClean_(p.submission_id, 80)
  };
  if (!d.name) throw new Error('Thiếu họ tên');
  if (!/^0\d{9,10}$/.test(d.phone)) throw new Error('Số điện thoại không hợp lệ');
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) throw new Error('Email không hợp lệ');
  if (d.date && !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) throw new Error('Ngày đến không hợp lệ');

  var cache = CacheService.getScriptCache();
  if (d.sid && cache.get('bk_sid_' + d.sid)) return bookingJson_({ ok: true, duplicate: true });
  var rateKey = 'bk_rate_' + d.phone;
  var count = parseInt(cache.get(rateKey) || '0', 10);
  if (count >= BOOKING_RATE_MAX) {
    bookingLog_(reqId, 'rate_limit', d.phone);
    throw new Error('Bạn đã gửi nhiều lần, vui lòng thử lại sau ít phút hoặc gọi hotline');
  }

  var code = 'LH' + Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyMMdd') + '-' + Math.floor(1000 + Math.random() * 9000);
  var now = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    bookingSheet_(BOOKING_SHEET).appendRow([
      code, now, d.name, "'" + d.phone, d.email, d.branch, bookingViDate_(d.date), d.slot,
      d.service, d.note, d.source, d.page, 'Mới', '', ''
    ]);
  } finally {
    lock.releaseLock();
  }
  cache.put(rateKey, String(count + 1), BOOKING_RATE_WINDOW_SEC);
  if (d.sid) cache.put('bk_sid_' + d.sid, '1', 21600);

  bookingNotifyStore_(code, d);
  bookingNotifyCustomer_(code, d);
  bookingLog_(reqId, 'created', code);
  return bookingJson_({ ok: true, code: code });
}

/* ───────────── Email ───────────── */

function bookingNotifyStore_(code, d) {
  var to = String(PropertiesService.getScriptProperties().getProperty('BOOKING_NOTIFY_EMAIL') || '').trim();
  if (!to) return;
  try {
    var rows = [
      ['Mã lịch', code], ['Họ tên', d.name], ['SĐT', d.phone], ['Email', d.email || '—'], ['Chi nhánh', d.branch || '—'],
      ['Ngày đến', bookingViDate_(d.date) || '—'], ['Khung giờ', d.slot || '—'], ['Dịch vụ', d.service || '—'], ['Ghi chú', d.note || '—']
    ];
    var html = '<p>Có lịch hẹn tư vấn mới cần gọi xác nhận:</p><table cellpadding="6" style="border-collapse:collapse">' +
      rows.map(function (r) { return '<tr><td style="border:1px solid #ddd"><b>' + r[0] + '</b></td><td style="border:1px solid #ddd">' + bookingEsc_(r[1]) + '</td></tr>'; }).join('') +
      '</table><p><a href="https://docs.google.com/spreadsheets/d/' + bookingSsId_() + '">Mở Sheet lịch hẹn</a></p>';
    MailApp.sendEmail({ to: to, subject: '[Lịch hẹn mới] ' + d.name + ' — ' + (bookingViDate_(d.date) || '') + ' ' + (d.slot || ''), htmlBody: html, replyTo: d.email || undefined });
  } catch (e) { bookingLog_(code, 'mail_store_error', String(e)); }
}

function bookingNotifyCustomer_(code, d) {
  var props = PropertiesService.getScriptProperties();
  if (!d.email || String(props.getProperty('BOOKING_CUSTOMER_EMAIL') || '').toLowerCase() === 'off') return;
  try {
    var store = props.getProperty('BOOKING_STORE_NAME') || 'Pharma Cosmetics';
    var hotline = props.getProperty('BOOKING_HOTLINE') || '';
    var html = '<p>Chào ' + bookingEsc_(d.name) + ',</p>' +
      '<p>' + bookingEsc_(store) + ' đã nhận yêu cầu đặt lịch tư vấn của bạn (mã <b>' + code + '</b>):</p><ul>' +
      (d.branch ? '<li>Chi nhánh: ' + bookingEsc_(d.branch) + '</li>' : '') +
      (d.date ? '<li>Ngày mong muốn: ' + bookingViDate_(d.date) + '</li>' : '') +
      (d.slot ? '<li>Khung giờ mong muốn: ' + bookingEsc_(d.slot) + '</li>' : '') +
      (d.service ? '<li>Dịch vụ: ' + bookingEsc_(d.service) + '</li>' : '') +
      '</ul><p><b>Lịch hẹn chưa được chốt.</b> Chuyên gia của chúng tôi sẽ gọi đến số ' + bookingEsc_(d.phone) + ' để xác nhận giờ hẹn.</p>' +
      (hotline ? '<p>Cần đổi lịch, vui lòng gọi hotline ' + bookingEsc_(hotline) + '.</p>' : '') +
      '<p>Trân trọng,<br>' + bookingEsc_(store) + '</p>';
    MailApp.sendEmail({ to: d.email, subject: store + ' — Đã nhận yêu cầu đặt lịch tư vấn (' + code + ')', htmlBody: html, name: store });
  } catch (e) { bookingLog_(code, 'mail_customer_error', String(e)); }
}

/* ───────────── Tiện ích ───────────── */

function bookingReadPayload_(e) {
  var raw = e && e.postData && e.postData.contents;
  if (!raw) throw new Error('Thiếu dữ liệu');
  if (raw.length > 20000) throw new Error('Dữ liệu quá lớn');
  return JSON.parse(raw);
}
function bookingSsId_() {
  var id = PropertiesService.getScriptProperties().getProperty('BOOKING_SPREADSHEET_ID');
  if (!id) throw new Error('Chưa cài đặt: chạy setupBookingSpreadsheet() trước');
  return id;
}
function bookingSheet_(name) { return SpreadsheetApp.openById(bookingSsId_()).getSheetByName(name); }
function bookingLog_(reqId, type, msg) {
  try { bookingSheet_(BOOKING_LOG_SHEET).appendRow([new Date(), reqId, type, String(msg).slice(0, 500)]); } catch (e) {}
}
function bookingClean_(v, max) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim();
  if (/^[=+\-@]/.test(s)) s = "'" + s; // chặn công thức Sheet
  return s.slice(0, max);
}
function bookingPhone_(v) { return String(v || '').replace(/[^\d+]/g, '').replace(/^\+?84/, '0'); }
function bookingViDate_(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : (iso || ''); }
function bookingEsc_(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function bookingId_() { return 'bk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function bookingJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
