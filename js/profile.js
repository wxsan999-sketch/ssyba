/* =====================================================================
   profile.js — โค้ดของหน้าโปรไฟล์ (profile.html)  ต้องล็อกอินก่อน

   หน้านี้มี 3 ส่วน:
     1) หัวโปรไฟล์   ชื่อผู้เล่น, สมัครเมื่อไร, มีกี่เกมใน Library, ให้ดาวไปกี่เกม
     2) Library      การ์ดของเกมที่เก็บไว้ (ใช้ cards.js ตัวเดียวกับหน้าแรก)
     3) แก้ไขโปรไฟล์  ฟอร์มเปลี่ยนชื่อผู้เล่น และฟอร์มเปลี่ยนรหัสผ่าน
   ===================================================================== */

window.onload = startProfilePage;

async function startProfilePage() {
  await loadAccount(); // โหลดข้อมูลผู้ใช้ / Library / ดาว จาก Supabase (account.js)

  // ยังไม่ล็อกอิน → ไปหน้าเข้าสู่ระบบ
  if (getCurrentUser() === null) {
    goToLogin();
    return;
  }

  showUserInHeader();
  showProfileHeader();
  showMyLibrary();
  setupNameForm();
  setupPasswordForm();
}


/* ---------- 1) หัวโปรไฟล์ ---------- */

function showProfileHeader() {
  const user = getCurrentUser();

  document.getElementById("profile-name").textContent = user.username;
  // Array.from แยกตัวอักษรให้ถูก แม้เป็นอีโมจิ → เอาตัวแรกมาทำรูปโปรไฟล์
  document.getElementById("profile-avatar").textContent = Array.from(user.username)[0].toUpperCase();

  // นับเกมที่ยังมีอยู่ใน games-data.js เท่านั้น
  let ratedCount = 0;
  for (const game of GAMES) {
    if (getRating(game.id).mine > 0) {
      ratedCount = ratedCount + 1;
    }
  }
  const libraryCount = getLibrary().filter(gameId => findGame(gameId) !== null).length;

  const parts = [];
  if (user.joinedAt) {
    // แสดงวันที่แบบไทย เช่น "24 พ.ย. 2569"
    const joined = new Date(user.joinedAt).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
    parts.push("สมาชิกตั้งแต่ " + joined);
  }
  parts.push("เกมใน Library " + libraryCount + " เกม");
  parts.push("ให้ดาวไปแล้ว " + ratedCount + " เกม");
  document.getElementById("profile-meta").textContent = parts.join(" · ");
}

// cards.js เรียกฟังก์ชันสองตัวนี้หลังกดเก็บลง Library / ให้ดาวสำเร็จ → ตัวเลขบนหัวโปรไฟล์อัปเดตทันที
function afterLibraryChange() {
  showProfileHeader();
}
function afterRatingChange() {
  showProfileHeader();
}


/* ---------- 2) Library ---------- */

function showMyLibrary() {
  // getLibrary() ให้แค่ id ของเกม เช่น [3, 1] → เอาไปหาข้อมูลเกมเต็ม ๆ ใน GAMES (findGame อยู่ใน cards.js)
  const myGames = [];
  for (const gameId of getLibrary()) {
    const game = findGame(gameId);
    if (game !== null) {          // ข้ามเกมที่ถูกลบออกจาก games-data.js ไปแล้ว
      myGames.push(game);
    }
  }

  // กด "✓ อยู่ใน Library" เพื่อเอาออก → การ์ดยังอยู่จนกว่าจะรีเฟรช กดซ้ำเพื่อเก็บกลับได้
  const grid = document.getElementById("game-grid");
  showGameCards(grid, myGames, "ยังไม่มีเกมใน Library — กด \"+ เก็บลง Library\" บนปกเกมในหน้าเกมทั้งหมด");
}


/* ---------- 3) ฟอร์มเปลี่ยนชื่อผู้เล่น ---------- */

function setupNameForm() {
  const form = document.getElementById("name-form");
  const input = document.getElementById("new-username");
  input.value = getCurrentUser().username; // ใส่ชื่อปัจจุบันไว้ให้แก้

  form.addEventListener("submit", async function (event) {
    event.preventDefault(); // ไม่ให้ฟอร์มรีเฟรชหน้า

    const errorBox = document.getElementById("name-error");
    const successBox = document.getElementById("name-success");
    const button = document.getElementById("name-button");
    errorBox.textContent = "";
    successBox.textContent = "";

    button.disabled = true;                          // กันกดซ้ำระหว่างรอฐานข้อมูล
    const error = await changeUsername(input.value); // account.js
    button.disabled = false;

    if (error !== null) {
      errorBox.textContent = error;
      return;
    }

    const newName = getCurrentUser().username;
    input.value = newName;
    successBox.textContent = "เปลี่ยนชื่อเป็น \"" + newName + "\" แล้ว ครั้งหน้าใช้ชื่อนี้เข้าสู่ระบบ";

    // ชื่อบนหน้าเว็บเปลี่ยนตามทันที ไม่ต้องรีเฟรช
    showProfileHeader();
    document.getElementById("header-user-name").textContent = newName;
    document.getElementById("password-form-username").value = newName;
  });
}


/* ---------- 4) ฟอร์มเปลี่ยนรหัสผ่าน ---------- */

function setupPasswordForm() {
  const form = document.getElementById("password-form");
  document.getElementById("password-form-username").value = getCurrentUser().username;

  form.addEventListener("submit", async function (event) {
    event.preventDefault();

    const currentPassword = document.getElementById("current-password").value;
    const newPassword = document.getElementById("new-password").value;
    const confirmPassword = document.getElementById("new-password-confirm").value;
    const errorBox = document.getElementById("password-error");
    const successBox = document.getElementById("password-success");
    const button = document.getElementById("password-button");
    errorBox.textContent = "";
    successBox.textContent = "";

    if (newPassword !== confirmPassword) {
      errorBox.textContent = "รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน";
      return;
    }

    button.disabled = true;
    const error = await changePassword(currentPassword, newPassword); // account.js
    button.disabled = false;

    if (error !== null) {
      errorBox.textContent = error;
      return;
    }

    form.reset();  // ล้างช่องรหัสผ่านทั้งหมด
    document.getElementById("password-form-username").value = getCurrentUser().username;
    successBox.textContent = "เปลี่ยนรหัสผ่านแล้ว ครั้งหน้าใช้รหัสผ่านใหม่เข้าสู่ระบบ";
  });
}
