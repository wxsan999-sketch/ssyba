/* =====================================================================
   account.js — ระบบบัญชีผู้ใช้: สมัครสมาชิก, เข้าสู่ระบบ, Library, ให้ดาว

   ข้อมูลทั้งหมดเก็บในฐานข้อมูล Supabase (ตั้งค่าที่ js/supabase-config.js)
     - อีเมล / รหัสผ่าน            → Supabase Auth สร้างและตรวจแฮช bcrypt ฝั่งเซิร์ฟเวอร์
     - ชื่อผู้ใช้                    → ตาราง profiles (สร้างให้อัตโนมัติตอนสมัคร)
     - Library                     → ตาราง library
     - ดาว                          → ตาราง ratings
     (โครงสร้างตารางและกฎความปลอดภัย ดูใน supabase/schema.sql)

   วิธีทำงาน:
     1) ทุกหน้าเรียก await loadAccount() ครั้งเดียวตอนเปิดหน้า
        → ดึงข้อมูลผู้ใช้ / Library / ดาว จากฐานข้อมูลมาเก็บไว้ในตัวแปร
     2) ตอนสร้างการ์ด อ่านจากตัวแปร (getCurrentUser, getLibrary, getRating) ไม่ต้องรอเน็ต
     3) ตอนกดปุ่ม (toggleLibrary, rateGame) ส่งไปบันทึกที่ฐานข้อมูลก่อน
        บันทึกสำเร็จแล้วค่อยแก้ตัวแปรให้ตรงกัน

   หน้าโปรไฟล์ใช้ changeUsername และ changePassword (ข้อ 1.1) แก้ชื่อผู้เล่นและรหัสผ่าน

   ฟังก์ชันที่ส่งไปฐานข้อมูลจะคืนค่า: สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ (ภาษาไทย)
   ===================================================================== */


/* ---------- เชื่อมต่อ Supabase ---------- */

// supabase.createClient มาจากไฟล์ supabase-js ที่โหลดจาก CDN ในหัว HTML
// ถ้ายังไม่ได้ใส่ key ใน supabase-config.js → db = null (เว็บยังเปิดดูเกมได้ แต่ล็อกอินไม่ได้)
let db = null;
if (globalThis.supabase && (SUPABASE_KEY.startsWith("sb_publishable_") || SUPABASE_KEY.startsWith("eyJ"))) {
  db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
} else {
  console.warn("ระบบบัญชี SSyba ยังไม่พร้อมใช้งาน");
}

const NOT_READY_MESSAGE = "ยังเชื่อมต่อระบบบัญชีไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วรีเฟรชหน้า";


/* ---------- ข้อมูลที่ดึงมาจากฐานข้อมูลตอนเปิดหน้า ---------- */

let currentUser = null; // คนที่ล็อกอินอยู่ { id, username, email }   ยังไม่ล็อกอิน = null
let myLibrary = [];     // id ของเกมใน Library ของเรา เรียงจากที่เก็บล่าสุด เช่น [3, 1]
let allRatings = [];    // ดาวทุกแถวในตาราง ratings เช่น [{ game_id: 1, user_id: "...", stars: 4 }, ...]


/* ---------- 0) โหลดข้อมูลตอนเปิดหน้า ---------- */

async function loadAccount() {
  if (db === null) {
    return;
  }

  try {
    // ใครล็อกอินอยู่ (Supabase จำการล็อกอินไว้ในเบราว์เซอร์ให้เอง ปิดเว็บแล้วเปิดใหม่ก็ยังอยู่)
    const sessionResult = await db.auth.getSession();
    const session = sessionResult.data.session;
    if (session !== null) {
      currentUser = makeUser(session.user);

      // ชื่อผู้ใช้ล่าสุดและวันที่สมัคร อยู่ในตาราง profiles
      // เทียบกับ SQL: SELECT username, created_at FROM profiles WHERE id = ?
      const profileResult = await db
        .from("profiles")
        .select("username, created_at")
        .eq("id", currentUser.id)
        .maybeSingle(); // ได้ 1 แถว หรือ null ถ้าไม่เจอ

      if (profileResult.error) {
        console.error("โหลดโปรไฟล์ไม่ได้:", translateError(profileResult.error));
      } else if (profileResult.data !== null) {
        currentUser.username = profileResult.data.username;
        currentUser.joinedAt = profileResult.data.created_at;
      }
    }

    // ดาวของทุกเกม (ทุกคนดูได้ ไม่ต้องล็อกอิน)
    // เทียบกับ SQL: SELECT game_id, user_id, stars FROM ratings
    const ratingsResult = await db.from("ratings").select("game_id, user_id, stars");
    if (ratingsResult.error) {
      console.error("โหลดดาวไม่ได้:", translateError(ratingsResult.error));
    } else {
      allRatings = ratingsResult.data;
    }

    // Library ของเรา (ล็อกอินแล้วเท่านั้น)
    // เทียบกับ SQL: SELECT game_id FROM library WHERE user_id = ? ORDER BY added_at DESC
    if (currentUser !== null) {
      const libraryResult = await db
        .from("library")
        .select("game_id")
        .eq("user_id", currentUser.id)
        .order("added_at", { ascending: false });

      if (libraryResult.error) {
        console.error("โหลด Library ไม่ได้:", translateError(libraryResult.error));
      } else {
        for (const row of libraryResult.data) {
          myLibrary.push(row.game_id);
        }
      }
    }
  } catch (error) {
    // ต่อเน็ตไม่ได้ ฯลฯ → ยังเปิดหน้าเว็บได้ แค่ไม่มีข้อมูลบัญชี
    console.error("ติดต่อ Supabase ไม่ได้:", error);
  }
}

// ข้อมูลผู้ใช้ของ Supabase มีหลายช่อง → เอาแค่ที่เว็บเราใช้
// (ชื่อผู้ใช้ตรงนี้เป็นค่าสำรอง loadAccount จะเปลี่ยนเป็นชื่อจากตาราง profiles ให้)
function makeUser(supabaseUser) {
  let username = supabaseUser.user_metadata.username; // ชื่อที่กรอกตอนสมัคร
  if (!username) {
    username = supabaseUser.email.split("@")[0];       // ไม่มีชื่อ → ใช้ส่วนหน้า @ ของอีเมล
  }
  return { id: supabaseUser.id, username: username, email: supabaseUser.email, joinedAt: supabaseUser.created_at };
}


/* ---------- 1) สมาชิก: สมัคร / เข้าสู่ระบบ / ออกจากระบบ ---------- */

// ผู้ใช้ที่ล็อกอินอยู่ → { id, username, email }    ยังไม่ล็อกอิน → null
function getCurrentUser() {
  return currentUser;
}

// Verify the cached login before redirecting back to a game that requires an account.
async function hasActiveLogin() {
  if (!db) return false;
  try {
    const { data: { session }, error: sessionError } = await db.auth.getSession();
    if (sessionError || !session?.user?.id) return false;
    const { data: { user }, error } = await db.auth.getUser();
    return Boolean(!error && user && !user.is_anonymous && user.id === session.user.id);
  } catch {
    return false;
  }
}

// สมัครสมาชิก: สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ
// ถ้าใน Supabase เปิด "Confirm email" ไว้ สมัครเสร็จจะยังไม่ล็อกอิน (getCurrentUser() ยังเป็น null)
// จนกว่าผู้ใช้จะกดลิงก์ยืนยันในอีเมล
async function registerUser(username, email, password, emailRedirectTo) {
  if (db === null) {
    return NOT_READY_MESSAGE;
  }

  username = username.trim();
  email = email.trim().toLowerCase();

  if (username.length < 3 || username.length > 30) {
    return "ชื่อผู้ใช้ต้องยาว 3–30 ตัวอักษร";
  }
  if (password.length < 6) {
    return "รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร";
  }

  const result = await db.auth.signUp({
    email: email,
    password: password,
    options: { data: { username: username }, emailRedirectTo }
  });

  if (result.error) {
    try {
      const { usernameConflict } = await import("./username-auth.js");
      if (await usernameConflict(globalThis.SSYBA_SUPABASE, username, result.error)) {
        return "ชื่อผู้เล่นนี้มีคนใช้แล้ว กรุณาเลือกชื่ออื่น";
      }
    } catch { /* The original signup error remains available when offline. */ }
    return translateError(result.error);
  }
  if (result.data.session !== null) {
    currentUser = makeUser(result.data.user); // ไม่ต้องยืนยันอีเมล → ล็อกอินให้เลย
  }
  return null;
}

// เข้าสู่ระบบ: สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ
async function loginUser(username, password) {
  if (db === null) {
    return NOT_READY_MESSAGE;
  }

  try {
    const { requestUsernameSession } = await import("./username-auth.js");
    const tokens = await requestUsernameSession(globalThis.SSYBA_SUPABASE, username, password);
    const result = await db.auth.setSession(tokens);
    if (result.error || !result.data.user) return NOT_READY_MESSAGE;
    currentUser = makeUser(result.data.user);
    return null;
  } catch (error) {
    return ERROR_MESSAGES[error?.code] ?? NOT_READY_MESSAGE;
  }
}

async function logoutUser() {
  if (db !== null) {
    await db.auth.signOut();
  }
  currentUser = null;
}


/* ---------- 1.1) แก้โปรไฟล์: เปลี่ยนชื่อผู้เล่น / เปลี่ยนรหัสผ่าน (ใช้ในหน้า profile.html) ---------- */

// เปลี่ยนชื่อผู้เล่น: สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ
// ชื่อนี้ใช้ทั้งเข้าสู่ระบบ, โชว์มุมขวาบน และโชว์บนกระดานอันดับ Sea Farm
async function changeUsername(newName) {
  if (db === null) {
    return NOT_READY_MESSAGE;
  }
  if (currentUser === null) {
    return "กรุณาเข้าสู่ระบบก่อน";
  }

  newName = newName.trim();
  if (newName.length < 3 || newName.length > 30) {
    return "ชื่อผู้เล่นต้องยาว 3–30 ตัวอักษร";
  }
  if (newName === currentUser.username) {
    return "นี่คือชื่อที่ใช้อยู่แล้ว";
  }
  if (await isUsernameTaken(newName)) {
    return "ชื่อผู้เล่นนี้มีคนใช้แล้ว กรุณาเลือกชื่ออื่น";
  }

  // เทียบกับ SQL: UPDATE profiles SET username = ? WHERE id = ?
  // กฎใน schema.sql ยอมให้แก้ได้แค่ช่อง username ของแถวตัวเองเท่านั้น
  const result = await db
    .from("profiles")
    .update({ username: newName })
    .eq("id", currentUser.id)
    .select("username");   // ขอแถวที่แก้แล้วกลับมาด้วย จะได้รู้ว่าแก้สำเร็จจริง

  if (result.error) {
    if (result.error.code === "23505") {   // ชนกับชื่อที่มีคนใช้ (unique index ใน username-auth.sql)
      return "ชื่อผู้เล่นนี้มีคนใช้แล้ว กรุณาเลือกชื่ออื่น";
    }
    return translateError(result.error);
  }
  if (result.data.length === 0) {
    return ERROR_MESSAGES["42501"];   // ไม่มีแถวไหนถูกแก้ = ไม่มีสิทธิ์ (เช่น หมดเวลาล็อกอิน)
  }

  // เก็บชื่อใหม่ในข้อมูลบัญชี (Auth) ด้วยให้ตรงกัน — ถ้าไม่สำเร็จก็ไม่เป็นไร เว็บอ่านชื่อจาก profiles เป็นหลัก
  try {
    await db.auth.updateUser({ data: { username: newName } });
  } catch (error) {
    console.error("อัปเดตชื่อใน Auth ไม่ได้:", error);
  }

  currentUser.username = result.data[0].username;
  return null;
}

// มีคนอื่นใช้ชื่อนี้อยู่หรือยัง (ไม่สนตัวพิมพ์เล็ก/ใหญ่ เช่น "Wxsan" = "wxsan")
// ฐานข้อมูลมี unique index กันชื่อซ้ำอยู่แล้ว ตรงนี้แค่เช็คก่อนเพื่อบอกผู้ใช้ให้ชัด
async function isUsernameTaken(name) {
  // ใส่ \ หน้าตัวอักษรพิเศษของ Regex (เช่น . * +) ให้ค้นเป็นตัวอักษรธรรมดา (วิธีเดียวกับ username-auth.js)
  const exactName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // เทียบกับ SQL: SELECT id FROM profiles WHERE username ~* '^ชื่อ$' AND id <> ? LIMIT 1
  //   (~* = เทียบแบบไม่สนตัวพิมพ์เล็ก/ใหญ่, ^ และ $ = ต้องตรงทั้งคำ)
  const result = await db
    .from("profiles")
    .select("id")
    .filter("username", "imatch", "^" + exactName + "$")
    .neq("id", currentUser.id)
    .limit(1);
  return !result.error && result.data.length > 0;
}

// เปลี่ยนรหัสผ่าน: สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ
// ต้องใส่รหัสผ่านเดิมก่อน กันคนอื่นมาเปลี่ยนรหัสตอนเราลืมออกจากระบบ
async function changePassword(currentPassword, newPassword) {
  if (db === null) {
    return NOT_READY_MESSAGE;
  }
  if (currentUser === null) {
    return "กรุณาเข้าสู่ระบบก่อน";
  }
  if (newPassword.length < 6) {
    return "รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร";
  }
  if (newPassword === currentPassword) {
    return ERROR_MESSAGES.same_password;
  }

  // 1) ตรวจรหัสผ่านเดิม: ลองเข้าสู่ระบบด้วยชื่อผู้เล่น + รหัสผ่านเดิม (วิธีเดียวกับหน้า login)
  try {
    const { requestUsernameSession } = await import("./username-auth.js");
    const tokens = await requestUsernameSession(globalThis.SSYBA_SUPABASE, currentUser.username, currentPassword);
    const sessionResult = await db.auth.setSession(tokens);
    if (sessionResult.error || sessionResult.data.user?.id !== currentUser.id) {
      return NOT_READY_MESSAGE;
    }
  } catch (error) {
    if (error?.code === "invalid_credentials") {
      return "รหัสผ่านเดิมไม่ถูกต้อง";
    }
    return ERROR_MESSAGES[error?.code] ?? NOT_READY_MESSAGE;
  }

  // 2) ตั้งรหัสผ่านใหม่ (Supabase Auth เข้ารหัสเก็บให้เอง)
  const result = await db.auth.updateUser({ password: newPassword });
  if (result.error) {
    return translateError(result.error);
  }
  return null;
}


/* ---------- 2) Library: เกมที่ผู้ใช้เก็บไว้ ---------- */

// id ของเกมใน Library ของเรา เช่น [3, 1]  (ยังไม่ล็อกอิน → [])
function getLibrary() {
  return myLibrary;
}

// ยังไม่มีเกมนี้ใน Library → เพิ่มเข้าไป,  มีอยู่แล้ว → เอาออก
// สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ    (ต้องล็อกอินก่อนเรียกฟังก์ชันนี้)
async function toggleLibrary(gameId) {
  const position = myLibrary.indexOf(gameId); // ไม่เจอ = -1
  let result;

  if (position === -1) {
    // เทียบกับ SQL: INSERT INTO library (user_id, game_id) VALUES (?, ?)
    result = await db.from("library").insert({ user_id: currentUser.id, game_id: gameId });
  } else {
    // เทียบกับ SQL: DELETE FROM library WHERE user_id = ? AND game_id = ?
    result = await db.from("library").delete().eq("user_id", currentUser.id).eq("game_id", gameId);
  }

  if (result.error) {
    return translateError(result.error);
  }

  // ฐานข้อมูลบันทึกแล้ว → แก้ตัวแปรในหน้าเว็บให้ตรงกัน
  if (position === -1) {
    myLibrary.unshift(gameId);     // ใส่ไว้หน้าสุด = เก็บล่าสุดขึ้นก่อน
  } else {
    myLibrary.splice(position, 1); // เอาออก
  }
  return null;
}


/* ---------- 3) ให้ดาว ---------- */

// สรุปคะแนนของเกม 1 เกม → { average: 4.5, count: 2, mine: 5 }
//   average = คะแนนเฉลี่ย (ทศนิยม 1 ตำแหน่ง)
//   count   = จำนวนคนที่ให้ดาว
//   mine    = ดาวที่เราให้ไว้ (ยังไม่ให้ หรือยังไม่ล็อกอิน = 0)
function getRating(gameId) {
  let total = 0;
  let count = 0;
  let mine = 0;

  for (const row of allRatings) {
    if (row.game_id === gameId) {
      total = total + row.stars;
      count = count + 1;
      if (currentUser !== null && row.user_id === currentUser.id) {
        mine = row.stars;
      }
    }
  }

  let average = 0;
  if (count > 0) {
    average = Math.round((total / count) * 10) / 10; // ปัดเหลือทศนิยม 1 ตำแหน่ง
  }
  return { average: average, count: count, mine: mine };
}

// ให้ดาว 1–5 กับเกม (ให้ซ้ำ = แก้ดาวเดิม)
// สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ    (ต้องล็อกอินก่อนเรียกฟังก์ชันนี้)
async function rateGame(gameId, stars) {
  // upsert = ยังไม่เคยให้ดาว → เพิ่มแถวใหม่,  เคยให้แล้ว → แก้แถวเดิม
  const result = await db.from("ratings").upsert({
    user_id: currentUser.id,
    game_id: gameId,
    stars: stars,
    rated_at: new Date().toISOString()
  });

  if (result.error) {
    return translateError(result.error);
  }

  // ฐานข้อมูลบันทึกแล้ว → แก้ตัวแปร allRatings ให้ตรงกัน
  let found = false;
  for (const row of allRatings) {
    if (row.game_id === gameId && row.user_id === currentUser.id) {
      row.stars = stars;
      found = true;
    }
  }
  if (!found) {
    allRatings.push({ game_id: gameId, user_id: currentUser.id, stars: stars });
  }
  return null;
}


/* ---------- 4) แปลงข้อความ error ของ Supabase เป็นภาษาไทย ---------- */

// รหัส error ที่เจอบ่อย → ข้อความที่จะโชว์ให้ผู้ใช้อ่าน
const ERROR_MESSAGES = {
  invalid_credentials: "ชื่อผู้เล่นหรือรหัสผ่านไม่ถูกต้อง",
  user_already_exists: "อีเมลนี้สมัครสมาชิกไว้แล้ว",
  email_exists: "อีเมลนี้สมัครสมาชิกไว้แล้ว",
  email_address_invalid: "รูปแบบอีเมลไม่ถูกต้อง",
  weak_password: "รหัสผ่านง่ายเกินไป ลองตั้งให้ยาวและเดายากขึ้น",
  same_password: "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม",
  reauthentication_needed: "ต้องยืนยันตัวตนอีกครั้ง กรุณาออกจากระบบแล้วเข้าใหม่ก่อนเปลี่ยนรหัสผ่าน",
  login_unavailable: NOT_READY_MESSAGE,
  email_not_confirmed: "ยังไม่ได้ยืนยันอีเมล กรุณากดลิงก์ในอีเมลที่ส่งไปก่อน",
  over_email_send_rate_limit: "ส่งอีเมลบ่อยเกินไป รอสักครู่แล้วลองใหม่",
  over_request_rate_limit: "ส่งคำขอบ่อยเกินไป รอสักครู่แล้วลองใหม่",
  PGRST205: "ยังไม่ได้สร้างตารางใน Supabase (รันไฟล์ supabase/schema.sql ก่อน)",
  "42P01": "ยังไม่ได้สร้างตารางใน Supabase (รันไฟล์ supabase/schema.sql ก่อน)",
  "42501": "ไม่มีสิทธิ์ทำรายการนี้ ลองออกจากระบบแล้วเข้าใหม่",
  "23505": "ข้อมูลนี้บันทึกไว้แล้ว ลองรีเฟรชหน้า",
  "23514": "ชื่อผู้เล่นต้องมีตัวอักษร ห้ามเป็นช่องว่างล้วน"
};

function translateError(error) {
  console.error(error); // ข้อความเต็ม (ภาษาอังกฤษ) ดูได้ใน DevTools → Console

  if (ERROR_MESSAGES[error.code] !== undefined) {
    return ERROR_MESSAGES[error.code];
  }
  return "เกิดข้อผิดพลาด: " + error.message;
}
