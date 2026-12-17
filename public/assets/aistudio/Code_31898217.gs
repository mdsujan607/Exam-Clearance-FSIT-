// ===== FSIT One Day Exam Permission - Google Apps Script =====
// Student form : <web app URL>            (everyone)
// Admin page   : <web app URL>?page=admin (needs ADMIN_PIN)
const SHEET_ID   = '1yXHqBalriycyyW6Ow3WSj-4pWKz0N72ZtbWX6BwWI0k';
const SHEET_NAME = 'Exam Permission';
const TZ = 'Asia/Dhaka';
const REMIND_EVERY_DAYS = 3;          // repeat reminder every N days until marked Paid
const DEPTS = ['CSE','SWE','CIS','MCT','ITM','RME','AIDE'];
const HEADERS = ['Timestamp','Permission Date','Student ID','Dept.','Contact Number Student','Contact Number Guardian',
                 'Due Amount','Due Payment Date','Email ID','Status','Approved At','Payment','Last Reminder'];
// column numbers (1-based)
const C = {TS:1, PDATE:2, ID:3, DEPT:4, PHONE:5, GUARD:6, DUE:7, DUEDATE:8, EMAIL:9, STATUS:10, APPROVED:11, PAY:12, REMIND:13};

function doGet(e) {
  const admin = e && e.parameter && e.parameter.page === 'admin';
  return HtmlService.createHtmlOutputFromFile(admin ? 'Admin' : 'Index')
    .setTitle(admin ? 'Exam Permission - Admin' : 'One Day Exam Permission - FSIT')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getSheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0 || sh.getRange(1, C.PAY).getValue() !== 'Payment') {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// ---------- Student submit ----------
function submitForm(d) {
  const clean = v => String(v || '').trim();
  const rec = {
    id: clean(d.id).toUpperCase(), dept: clean(d.dept), phone: clean(d.phone),
    guardian: clean(d.guardian), email: clean(d.email).toLowerCase(),
    due: clean(d.due), dueDate: clean(d.dueDate)
  };
  if (!rec.id || !rec.dept || !rec.phone || !rec.guardian || !rec.due || !rec.dueDate || !rec.email)
    throw new Error('Please fill in all fields.');
  if (DEPTS.indexOf(rec.dept) < 0) throw new Error('Please select a valid department.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rec.email)) throw new Error('Enter a valid email address.');
  if (!/^[0-9+\- ]{10,16}$/.test(rec.phone) || !/^[0-9+\- ]{10,16}$/.test(rec.guardian))
    throw new Error('Enter valid phone numbers.');
  if (isNaN(Number(rec.due)) || Number(rec.due) < 0) throw new Error('Due amount must be a number.');

  const today = Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = getSheet_();
    const last = sh.getLastRow();
    if (last > 1) {
      const vals = sh.getRange(2, C.PDATE, last - 1, 2).getDisplayValues(); // date, id
      if (vals.some(r => r[0] === today && r[1].toUpperCase() === rec.id))
        throw new Error('Student ID ' + rec.id + ' has already submitted a request today.');
    }
    const row = last + 1;
    sh.getRange(row, 1, 1, HEADERS.length).setNumberFormat('@');
    sh.getRange(row, 1, 1, HEADERS.length).setValues([[
      Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss'), today,
      rec.id, rec.dept, rec.phone, rec.guardian, rec.due, rec.dueDate, rec.email,
      'Pending', '', 'Due', ''
    ]]);
  } finally { lock.releaseLock(); }
  return { ok: true, id: rec.id, date: today };
}

// ---------- Admin ----------
function checkPin_(pin) {
  const cache = CacheService.getScriptCache();
  if (Number(cache.get('fails') || 0) >= 5) throw new Error('Too many wrong attempts. Try again in 10 minutes.');
  const real = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  if (!real) throw new Error('ADMIN_PIN is not set in Script properties.');
  if (String(pin) !== real) {
    cache.put('fails', String(Number(cache.get('fails') || 0) + 1), 600);
    throw new Error('Wrong PIN.');
  }
}

function adminList(pin, query) {
  checkPin_(pin);
  const sh = getSheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const vals = sh.getRange(2, 1, last - 1, HEADERS.length).getDisplayValues();
  const q = String(query || '').toLowerCase().trim();
  const out = [];
  for (let i = vals.length - 1; i >= 0; i--) {
    const v = vals[i];
    if (q && v.join(' ').toLowerCase().indexOf(q) < 0) continue;
    out.push({row: i + 2, pdate: v[C.PDATE-1], id: v[C.ID-1], dept: v[C.DEPT-1], phone: v[C.PHONE-1],
              guardian: v[C.GUARD-1], due: v[C.DUE-1], dueDate: v[C.DUEDATE-1], email: v[C.EMAIL-1],
              status: v[C.STATUS-1] || 'Pending', approved: v[C.APPROVED-1], pay: v[C.PAY-1] || 'Due',
              remind: v[C.REMIND-1]});
    if (out.length >= 300) break;
  }
  return out;
}

function adminAction(pin, row, action) {
  checkPin_(pin);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = getSheet_();
    row = Number(row);
    if (row < 2 || row > sh.getLastRow()) throw new Error('Row not found.');
    const v = sh.getRange(row, 1, 1, HEADERS.length).getDisplayValues()[0];
    if (action === 'approve') {
      sh.getRange(row, C.STATUS).setValue('Approved');
      sh.getRange(row, C.APPROVED).setValue(Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss'));
      mail_(v[C.EMAIL-1], 'One Day Exam Permission APPROVED - ' + v[C.ID-1],
        'Dear Student (' + v[C.ID-1] + '),\n\nYour one day exam permission request dated ' + v[C.PDATE-1] +
        ' has been APPROVED by FSIT.\n\nDue amount: ' + v[C.DUE-1] + ' BDT\nPayment commitment date: ' + v[C.DUEDATE-1] +
        '\n\nPlease pay the due amount by the committed date.\n\nFaculty of Science and Information Technology (FSIT)');
    } else if (action === 'unapprove') {
      sh.getRange(row, C.STATUS).setValue('Pending');
      sh.getRange(row, C.APPROVED).setValue('');
    } else if (action === 'paid') {
      sh.getRange(row, C.PAY).setValue('Paid');
    } else if (action === 'due') {
      sh.getRange(row, C.PAY).setValue('Due');
    } else throw new Error('Unknown action.');
  } finally { lock.releaseLock(); }
  return true;
}

function mail_(to, subject, body) {
  try { MailApp.sendEmail({to: to, subject: subject, body: body, name: 'FSIT Exam Office'}); }
  catch (e) { console.error('Mail failed for ' + to + ': ' + e); }
}

// ---------- Daily reminder for missed payment dates ----------
function sendReminders() {
  const sh = getSheet_();
  const last = sh.getLastRow();
  if (last < 2) return;
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const todayMs = new Date(today + 'T00:00:00').getTime();
  const vals = sh.getRange(2, 1, last - 1, HEADERS.length).getDisplayValues();
  let sent = 0, overdue = [];
  vals.forEach((v, i) => {
    const pay = v[C.PAY-1] || 'Due', dueDate = v[C.DUEDATE-1], email = v[C.EMAIL-1];
    if (pay === 'Paid' || !email || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || dueDate >= today) return;
    const lastR = v[C.REMIND-1];
    if (lastR && (todayMs - new Date(lastR + 'T00:00:00').getTime()) / 86400000 < REMIND_EVERY_DAYS) return;
    mail_(email, 'Reminder: Due payment date missed - ' + v[C.ID-1],
      'Dear Student (' + v[C.ID-1] + '),\n\nYou committed to pay your due amount of ' + v[C.DUE-1] +
      ' BDT by ' + dueDate + ', but our records show it is still unpaid.\n\n' +
      'Please clear the due amount immediately and contact the FSIT office. ' +
      'Further one day exam permission may not be granted until the payment is made.\n\n' +
      'Faculty of Science and Information Technology (FSIT)');
    sh.getRange(i + 2, C.REMIND).setNumberFormat('@').setValue(today);
    overdue.push(v[C.ID-1] + ' (' + v[C.DUE-1] + ' BDT, due ' + dueDate + ')');
    sent++;
  });
  if (sent) mail_(Session.getEffectiveUser().getEmail(), 'Exam permission: ' + sent + ' reminder(s) sent',
                  'Reminders sent today to:\n\n' + overdue.join('\n'));
}

// Run ONCE from the editor to schedule the daily 9:00 AM (Dhaka) reminder check
function setupDailyReminder() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sendReminders').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendReminders').timeBased().everyDays(1).atHour(9).inTimezone(TZ).create();
}
