/* =====================================================================
   common.js — ฟังก์ชันที่ใช้ร่วมกันทุกหน้า
   ต้องโหลดหลัง account.js (ใช้ getCurrentUser และ logoutUser จากไฟล์นั้น)
   ===================================================================== */


// สร้าง element + ใส่ class + ใส่ข้อความ ในคำสั่งเดียว
// ตัวอย่าง: makeElement("p", "game-desc", "สวัสดี")  →  <p class="game-desc">สวัสดี</p>
function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  element.className = className;

  if (text !== undefined) {
    // ใช้ textContent ไม่ใช้ innerHTML เพราะปลอดภัยกว่า (สไลด์ Week 7)
    element.textContent = text;
  }
  return element;
}

// ส่วนหัวเว็บ: ถ้าล็อกอินอยู่ → เปลี่ยนปุ่ม "เข้าสู่ระบบ / สมัครสมาชิก" มุมขวาบน
// เป็นชื่อผู้ใช้ (กดแล้วไปหน้าโปรไฟล์) + ปุ่ม "ออกจากระบบ"   (ยังไม่ล็อกอิน → ใช้ปุ่มเดิมที่เขียนไว้ใน HTML)
function showUserInHeader() {
  const user = getCurrentUser();
  if (user === null) {
    return;
  }

  const box = document.getElementById("header-buttons");
  box.textContent = ""; // ลบปุ่มเดิมออกก่อน

  const profileLink = makeElement("a", "user-name", user.username);
  profileLink.id = "header-user-name";   // หน้าโปรไฟล์ใช้ id นี้เปลี่ยนชื่อที่ส่วนหัวหลังแก้ชื่อ
  profileLink.href = "profile.html";
  profileLink.title = "ดูโปรไฟล์และ Library ของคุณ";
  if (window.location.pathname.endsWith("/profile.html")) {
    profileLink.setAttribute("aria-current", "page");
  }
  box.appendChild(profileLink);

  const logoutButton = makeElement("button", "btn btn-outline", "ออกจากระบบ");
  logoutButton.type = "button";
  logoutButton.addEventListener("click", async function () {
    await logoutUser(); // รอ Supabase ออกจากระบบให้เสร็จก่อน แล้วค่อยเปลี่ยนหน้า
    window.location.href = "index.html";
  });
  box.appendChild(logoutButton);
}

// พาไปหน้าเข้าสู่ระบบ (ใช้ตอนกดปุ่มที่ต้องล็อกอินก่อน)
function goToLogin() {
  window.location.href = makeLoginLink();
}

// ลิงก์ไปหน้าเข้าสู่ระบบ ที่จำไว้ว่าล็อกอินเสร็จแล้วให้กลับมาหน้าไหน
//   ?need-login   = บอกหน้า login ให้ขึ้นข้อความอธิบายว่าทำไมต้องล็อกอิน
//   &next=...     = หน้าที่จะกลับมาหลังล็อกอิน เช่น play.html?id=3 (login.js ตรวจอีกทีว่าเป็นหน้าของเว็บเราจริง)
// ตัวอย่าง: อยู่หน้า play.html?id=3 → "login.html?need-login&next=play.html%3Fid%3D3"
function makeLoginLink() {
  const thisPage = window.location.pathname.split("/").pop() + window.location.search;
  return "login.html?need-login&next=" + encodeURIComponent(thisPage);
}

// The cookie records the preference only. The player name stays in this portal's local storage.
function prepareRememberedUsername() {
  const checkbox = document.getElementById("remember-username");
  const input = document.getElementById("username");
  if (!checkbox || !input) return;
  const path = new URL(".", window.location.href).pathname;
  const cookie = "sea_farm_remember_username";
  const storageKey = cookie + ":" + path;
  const lifetime = 30 * 24 * 60 * 60;
  const attributes = "; Path=" + path + "; SameSite=Lax" + (window.location.protocol === "https:" ? "; Secure" : "");

  // The previous form remembered email. Start username storage only on a new opt-in.
  const oldCookie = "sea_farm_remember_email";
  try { localStorage.removeItem(oldCookie + ":" + path); } catch { /* Storage may be blocked. */ }
  try {
    if (document.cookie.split(";").some(part => part.trim().startsWith(oldCookie + "="))) {
      document.cookie = oldCookie + "=; Max-Age=0" + attributes;
    }
  } catch { /* Cookies may be blocked. */ }

  function optedIn() {
    return document.cookie.split(";").some(part => part.trim() === cookie + "=1");
  }

  function forget() {
    try { localStorage.removeItem(storageKey); } catch { /* Storage may be blocked. */ }
    try { document.cookie = cookie + "=; Max-Age=0" + attributes; } catch { /* Cookies may be blocked. */ }
  }

  function restore() {
    checkbox.checked = false;
    try {
      if (!optedIn()) {
        localStorage.removeItem(storageKey);
        return;
      }
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (typeof saved?.username === "string" && saved.username.trim() &&
          Number.isFinite(saved.expiresAt) && saved.expiresAt > Date.now()) {
        checkbox.checked = true;
        if (!input.value) input.value = saved.username;
        return;
      }
    } catch { /* Discard unreadable preferences and keep the form usable. */ }
    forget();
  }

  function save(username) {
    if (!checkbox.checked) return;
    try {
      document.cookie = cookie + "=1; Max-Age=" + lifetime + attributes;
      if (!optedIn()) return;
      localStorage.setItem(storageKey, JSON.stringify({ username: username.trim(), expiresAt: Date.now() + lifetime * 1000 }));
    } catch { forget(); }
  }

  checkbox.addEventListener("change", () => { if (!checkbox.checked) forget(); });
  restore();
  return { save, restore };
}

// Both account pages use the same fixed destinations, including on GitHub Pages.
function prepareSeaFarmAuthPage() {
  const request = new URLSearchParams(window.location.search);
  if (request.get("game") !== "sea-farm") return null;

  const accountParams = new URLSearchParams({ game: "sea-farm" });
  const destination = new URL("games/sea-farm/", window.location.href);
  const mode = request.get("mode");
  if (mode === "garden" || mode === "reef") {
    accountParams.set("mode", mode);
    destination.hash = mode === "garden" ? "/crops_farm" : "/farm_laboratory";
    const farm = request.get("farm");
    if (mode === "reef" && farm && /^[A-Za-z0-9+/=]{1,1800}$/.test(farm)) {
      accountParams.set("farm", farm);
      destination.searchParams.set("farm", farm);
    }
  }

  for (const link of document.querySelectorAll('a[href="login.html"], a[href="register.html"]')) {
    link.search = accountParams.toString();
  }
  document.getElementById("sea-farm-rankings").hidden = false;
  return destination.href;
}
