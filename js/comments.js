/* =====================================================================
   comments.js — ความคิดเห็นใต้เกม ตอบกลับกันได้ (ใช้ในหน้า play.html)

   ข้อมูลอยู่ในตาราง game_comments ของ Supabase (สร้างด้วย supabase/game-page.sql)
     - ความคิดเห็นหลัก (parent_id ว่าง)   เรียงจากใหม่ → เก่า
     - การตอบกลับ (parent_id = เลขความคิดเห็นหลัก)  อยู่ใต้ความคิดเห็นหลัก เรียงจากเก่า → ใหม่
     - ตอบได้ 1 ชั้น เหมือนคอมเมนต์ YouTube: กด "ตอบกลับ" ที่การตอบกลับ
       จะตอบไว้ใต้ความคิดเห็นหลักเดียวกัน และขึ้นต้นด้วย @ชื่อคนที่เราตอบ
     - ทุกคนอ่านได้ / เขียนต้องล็อกอิน / ลบได้เฉพาะของตัวเอง (กฎอยู่ในฐานข้อมูล)

   หน้าตา HTML ของความคิดเห็น 1 อัน (สร้างในฟังก์ชัน createCommentItem):

   <li class="comment" data-comment-id="5">
     <span class="comment-avatar">W</span>
     <div class="comment-main">
       <p class="comment-head"><span class="comment-author">wxsan</span> <time>5 นาทีที่แล้ว</time></p>
       <p class="comment-body">เกมสนุกมาก</p>
       <div class="comment-tools"> [ตอบกลับ] [ลบ] </div>
       <ol class="reply-list"> ...การตอบกลับ (หน้าตาเหมือนกัน)... </ol>
     </div>
   </li>
   ===================================================================== */

let commentGameId = 0;  // id ของเกมที่กำลังดูความคิดเห็น
let gameComments = [];  // ความคิดเห็นทั้งหมดของเกมนี้ ที่ดึงมาจากฐานข้อมูล

// ช่องที่ดึงมาจากตาราง game_comments
// profiles(username) = ดึงชื่อผู้เขียนจากตาราง profiles มาด้วยในคำสั่งเดียว (เหมือน JOIN ใน SQL)
const COMMENT_COLUMNS = "id, user_id, parent_id, body, created_at, profiles(username)";

const COMMENTS_NOT_READY = "ยังไม่ได้เปิดระบบความคิดเห็น (ต้องรันไฟล์ supabase/game-page.sql ใน Supabase ก่อน)";


/* ---------- 0) เริ่มต้น ---------- */

function setupComments(game) {
  commentGameId = game.id;

  if (getCurrentUser() === null) {
    // ยังไม่ล็อกอิน → ซ่อนช่องเขียน ขึ้นลิงก์เข้าสู่ระบบแทน
    document.getElementById("comment-login-link").href = makeLoginLink(); // common.js
    document.getElementById("comment-login").hidden = false;
  } else {
    const form = document.getElementById("comment-form");
    form.hidden = false;
    form.addEventListener("submit", handleCommentSubmit);
  }

  // Event Delegation: ปุ่ม "ตอบกลับ" / "ลบ" / ฟอร์มตอบกลับ ของทุกความคิดเห็น ดักที่ <ol> จุดเดียว
  const list = document.getElementById("comment-list");
  list.addEventListener("click", handleCommentListClick);
  list.addEventListener("submit", handleReplySubmit);

  loadComments();
}


/* ---------- 1) โหลดและแสดงความคิดเห็น ---------- */

async function loadComments() {
  if (db === null) {
    showCommentNotice(NOT_READY_MESSAGE);
    return;
  }

  // เทียบกับ SQL: SELECT ... FROM game_comments WHERE game_id = ? ORDER BY created_at
  const result = await db
    .from("game_comments")
    .select(COMMENT_COLUMNS)
    .eq("game_id", commentGameId)
    .order("created_at", { ascending: true })
    .limit(500);

  if (result.error) {
    showCommentNotice(commentErrorText(result.error));
    return;
  }
  gameComments = result.data;
  showComments();
}

// วาดรายการความคิดเห็นทั้งหมดใหม่ จากตัวแปร gameComments
function showComments() {
  const list = document.getElementById("comment-list");
  list.textContent = "";

  // แยกเป็นความคิดเห็นหลัก กับการตอบกลับ (จัดกลุ่มตามเลขความคิดเห็นหลัก)
  const topComments = [];
  const repliesByParent = {}; // เช่น { 5: [การตอบกลับ, การตอบกลับ], 8: [...] }
  for (const comment of gameComments) {
    if (comment.parent_id === null) {
      topComments.push(comment);
    } else {
      if (repliesByParent[comment.parent_id] === undefined) {
        repliesByParent[comment.parent_id] = [];
      }
      repliesByParent[comment.parent_id].push(comment);
    }
  }

  document.getElementById("comment-count").textContent =
    gameComments.length > 0 ? "(" + gameComments.length + ")" : "";

  if (topComments.length === 0) {
    list.appendChild(makeElement("li", "comment-empty", "ยังไม่มีความคิดเห็น มาเป็นคนแรกที่เล่าว่าเกมนี้เป็นยังไง"));
    return;
  }

  topComments.reverse(); // ข้อมูลเรียงเก่า → ใหม่ กลับด้านให้ความคิดเห็นใหม่สุดอยู่บน
  for (const comment of topComments) {
    const item = createCommentItem(comment);

    const replyList = makeElement("ol", "reply-list");
    for (const reply of repliesByParent[comment.id] || []) {
      replyList.appendChild(createCommentItem(reply));
    }
    item.querySelector(".comment-main").appendChild(replyList);
    list.appendChild(item);
  }
}

function createCommentItem(comment) {
  const name = getCommentAuthor(comment);
  const item = makeElement("li", comment.parent_id === null ? "comment" : "comment reply");
  item.dataset.commentId = comment.id;
  item.dataset.author = name;

  // วงกลมตัวอักษรแรกของชื่อ (Array.from แยกตัวอักษรไทย/อีโมจิได้ถูก)
  const avatar = makeElement("span", "comment-avatar", Array.from(name)[0].toUpperCase());
  avatar.setAttribute("aria-hidden", "true");
  item.appendChild(avatar);

  const main = makeElement("div", "comment-main");

  const head = makeElement("p", "comment-head");
  head.appendChild(makeElement("span", "comment-author", name));
  const time = makeElement("time", "comment-time", timeAgo(comment.created_at));
  time.dateTime = comment.created_at;
  time.title = new Date(comment.created_at).toLocaleString("th-TH");
  head.appendChild(time);
  main.appendChild(head);

  main.appendChild(makeElement("p", "comment-body", comment.body)); // textContent: ปลอดภัยจากโค้ดแปลกปลอม

  const tools = makeElement("div", "comment-tools");
  const replyButton = makeElement("button", "comment-tool reply-btn", "ตอบกลับ");
  replyButton.type = "button";
  tools.appendChild(replyButton);

  const me = getCurrentUser();
  if (me !== null && me.id === comment.user_id) {
    const deleteButton = makeElement("button", "comment-tool delete-btn", "ลบ");
    deleteButton.type = "button";
    tools.appendChild(deleteButton);
  }
  main.appendChild(tools);

  item.appendChild(main);
  return item;
}

function getCommentAuthor(comment) {
  if (comment.profiles && comment.profiles.username) {
    return comment.profiles.username;
  }
  return "ผู้เล่น";
}

// ข้อความแทนรายการ เช่น "ยังไม่ได้เปิดระบบความคิดเห็น"
function showCommentNotice(text) {
  const list = document.getElementById("comment-list");
  list.textContent = "";
  list.appendChild(makeElement("li", "comment-empty", text));
}

// แปลงเวลาเป็นข้อความ เช่น "5 นาทีที่แล้ว", "เมื่อวาน"
function timeAgo(isoText) {
  const seconds = Math.round((Date.now() - new Date(isoText).getTime()) / 1000);
  if (seconds < 60) {
    return "เมื่อสักครู่";
  }

  // Intl.RelativeTimeFormat = ตัวช่วยของเบราว์เซอร์ เขียนเวลาแบบ "x ที่แล้ว" เป็นภาษาไทยให้
  const format = new Intl.RelativeTimeFormat("th", { numeric: "auto" });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return format.format(-minutes, "minute");
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return format.format(-hours, "hour");
  }
  const days = Math.floor(hours / 24);
  if (days < 30) {
    return format.format(-days, "day");
  }
  return new Date(isoText).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
}

// error ของตาราง game_comments → ข้อความภาษาไทย
function commentErrorText(error) {
  if (error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST200") {
    console.error(error);
    return COMMENTS_NOT_READY;
  }
  return translateError(error); // account.js
}


/* ---------- 2) เขียนความคิดเห็น / ตอบกลับ ---------- */

// ช่องเขียนความคิดเห็นหลัก (ด้านบน)
async function handleCommentSubmit(event) {
  event.preventDefault();
  const input = document.getElementById("comment-input");
  const errorBox = document.getElementById("comment-error");
  const button = document.getElementById("comment-button");

  button.disabled = true;
  const error = await postComment(input.value, null);
  button.disabled = false;

  errorBox.textContent = error || "";
  if (error === null) {
    input.value = "";
  }
}

// ส่งความคิดเห็นไปเก็บในฐานข้อมูล: สำเร็จ → null,  ไม่สำเร็จ → ข้อความบอกสาเหตุ
async function postComment(text, parentId) {
  const body = text.trim();
  if (body === "") {
    return "พิมพ์ข้อความก่อนส่ง";
  }
  if (body.length > 500) {
    return "ข้อความยาวได้ไม่เกิน 500 ตัวอักษร";
  }
  if (db === null) {
    return NOT_READY_MESSAGE;
  }

  // เทียบกับ SQL: INSERT INTO game_comments (game_id, user_id, parent_id, body) VALUES (...)
  // .select(...) = ขอแถวที่เพิ่งบันทึกกลับมาด้วย (ได้เลขที่และเวลาจากฐานข้อมูล)
  const result = await db
    .from("game_comments")
    .insert({ game_id: commentGameId, user_id: getCurrentUser().id, parent_id: parentId, body: body })
    .select(COMMENT_COLUMNS);

  if (result.error) {
    return commentErrorText(result.error);
  }
  gameComments.push(result.data[0]);
  showComments();
  return null;
}

function handleCommentListClick(event) {
  const clicked = event.target;
  const item = clicked.closest(".comment");
  if (item === null) {
    return;
  }

  if (clicked.classList.contains("reply-btn")) {
    openReplyForm(item);
  } else if (clicked.classList.contains("delete-btn")) {
    deleteComment(Number(item.dataset.commentId));
  } else if (clicked.classList.contains("reply-cancel")) {
    clicked.closest(".reply-form").remove();
  }
}

// เปิดช่องตอบกลับ ใต้ความคิดเห็นหลักของกลุ่มนั้น
function openReplyForm(item) {
  if (getCurrentUser() === null) {
    goToLogin();
    return;
  }

  // ตอบที่การตอบกลับ → ไปตอบใต้ความคิดเห็นหลักของมัน และขึ้นต้นด้วย @ชื่อ
  const topItem = item.classList.contains("reply") ? item.parentElement.closest(".comment") : item;
  let startText = "";
  if (item !== topItem) {
    startText = "@" + item.dataset.author + " ";
  }

  // ปิดช่องตอบกลับอันอื่นที่เปิดค้างไว้ (เปิดได้ทีละอัน)
  for (const oldForm of document.querySelectorAll(".reply-form")) {
    oldForm.remove();
  }

  const form = makeElement("form", "reply-form");
  form.dataset.parentId = topItem.dataset.commentId;

  const input = makeElement("textarea", "reply-input");
  input.rows = 2;
  input.maxLength = 500;
  input.required = true;
  input.placeholder = "ตอบกลับ " + topItem.dataset.author + "…";
  input.setAttribute("aria-label", "เขียนการตอบกลับ");
  input.value = startText;
  form.appendChild(input);

  const row = makeElement("div", "comment-form-row");
  row.appendChild(makeElement("p", "form-error reply-error"));
  const cancel = makeElement("button", "btn btn-outline reply-cancel", "ยกเลิก");
  cancel.type = "button";
  row.appendChild(cancel);
  const send = makeElement("button", "btn btn-primary reply-send", "ตอบกลับ");
  send.type = "submit";
  row.appendChild(send);
  form.appendChild(row);

  topItem.querySelector(".comment-main").appendChild(form);
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length); // เคอร์เซอร์ไปท้ายข้อความ
}

async function handleReplySubmit(event) {
  const form = event.target.closest(".reply-form");
  if (form === null) {
    return;
  }
  event.preventDefault();

  const send = form.querySelector(".reply-send");
  send.disabled = true;
  const error = await postComment(form.querySelector(".reply-input").value, Number(form.dataset.parentId));
  send.disabled = false;

  if (error !== null) {
    form.querySelector(".reply-error").textContent = error;
  }
  // สำเร็จ → showComments() วาดรายการใหม่ทั้งหมด ฟอร์มตอบกลับจึงหายไปเอง
}


/* ---------- 3) ลบความคิดเห็น ---------- */

async function deleteComment(commentId) {
  if (!confirm("ลบความคิดเห็นนี้? (การตอบกลับใต้ความคิดเห็นนี้จะหายไปด้วย)")) {
    return;
  }

  // เทียบกับ SQL: DELETE FROM game_comments WHERE id = ?   (ฐานข้อมูลยอมให้ลบเฉพาะของตัวเอง)
  const result = await db.from("game_comments").delete().eq("id", commentId).select("id");
  if (result.error) {
    alert(commentErrorText(result.error));
    return;
  }
  if (result.data.length === 0) {
    alert(ERROR_MESSAGES["42501"]); // ไม่มีแถวไหนถูกลบ = ไม่ใช่ของเรา
    return;
  }

  // เอาความคิดเห็นนั้น และการตอบกลับใต้มัน ออกจากตัวแปร แล้ววาดใหม่
  // filter = เก็บไว้เฉพาะตัวที่เงื่อนไขเป็นจริง (สไลด์ Week 6: Array method)
  gameComments = gameComments.filter(function (comment) {
    return comment.id !== commentId && comment.parent_id !== commentId;
  });
  showComments();
}
