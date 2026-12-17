import { createHash, timingSafeEqual } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

function env(name) {
  return Netlify.env.get(name);
}

function services() {
  const projectId = env("FIREBASE_PROJECT_ID");
  const clientEmail = env("FIREBASE_CLIENT_EMAIL");
  const privateKey = env("FIREBASE_PRIVATE_KEY")?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Firebase Admin credentials are not configured in Netlify.");
  }
  const app = getApps()[0] || initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId
  });
  return { auth: getAuth(app), db: getFirestore(app) };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function checkLock(db, uid, ip, failed = false, reset = false) {
  const key = createHash("sha256").update(uid).digest("hex");
  const ref = db.collection("adminSecurity").doc(key);
  const now = Date.now();
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : {};
    const lockUntil = Number(data.lockUntil || 0);
    if (lockUntil > now) return { blocked: true, retryAfter: Math.ceil((lockUntil - now) / 1000) };
    if (failed) {
      const attempts = Number(data.attempts || 0) + 1;
      if (attempts >= 5) {
        tx.set(ref, { attempts: 0, lockUntil: now + 15 * 60 * 1000, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return { blocked: true, retryAfter: 15 * 60 };
      }
      tx.set(ref, { attempts, lockUntil: 0, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { blocked: false, attemptsLeft: 5 - attempts };
    }
    if (reset) {
      tx.set(ref, { attempts: 0, lockUntil: 0, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    return { blocked: false };
  });
}

export default async (request, context) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let body;
  try { body = await request.json(); }
  catch { return json({ error: "Invalid JSON." }, 400); }

  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return json({ error: "Sign in first." }, 401);

  try {
    const { auth, db } = services();
    const decoded = await auth.verifyIdToken(token, true);
    const action = String(body.action || "");
    const lock = await checkLock(db, decoded.uid, context.ip, false, true);
    if (lock.blocked) return json({ error: "Admin access is temporarily locked. Try again in 15 minutes.", retryAfter: lock.retryAfter }, 429);

    if (action === "bootstrap") {
      const expectedEmail = (env("ADMIN_EMAIL") || "").trim().toLowerCase();
      const setupSecret = env("ADMIN_SETUP_SECRET") || "";
      const valid = expectedEmail &&
        String(decoded.email || "").toLowerCase() === expectedEmail &&
        decoded.email_verified === true &&
        setupSecret.length >= 24 &&
        sameSecret(body.setupSecret, setupSecret);
      if (!valid) {
        const failed = await checkLock(db, decoded.uid, context.ip, true);
        return json({ error: failed.blocked ? "Too many failed attempts. Locked for 15 minutes." : "Admin verification failed.", attemptsLeft: failed.attemptsLeft }, failed.blocked ? 429 : 403);
      }
      const user = await auth.getUser(decoded.uid);
      await auth.setCustomUserClaims(decoded.uid, { ...(user.customClaims || {}), admin: true });
      await checkLock(db, decoded.uid, context.ip);
      return json({ ok: true, message: "Admin role enabled. Refresh your ID token." });
    }

    if (decoded.admin !== true) {
      const failed = await checkLock(db, decoded.uid, context.ip, true);
      return json({ error: failed.blocked ? "Too many failed attempts. Locked for 15 minutes." : "Administrator permission required.", attemptsLeft: failed.attemptsLeft }, failed.blocked ? 429 : 403);
    }

    await checkLock(db, decoded.uid, context.ip);
    if (action === "overview") {
      const [profilesSnap, giftsSnap] = await Promise.all([
        db.collection("profiles").limit(100).get(),
        db.collection("gifts").orderBy("createdAt", "desc").limit(20).get()
      ]);
      const users = await Promise.all(profilesSnap.docs.map(async doc => {
        const wallet = await db.collection("wallets").doc(doc.id).get();
        const p = doc.data();
        return {
          uid: doc.id,
          username: p.username || "",
          displayName: p.displayName || p.username || "Пользователь",
          stars: Number(wallet.data()?.balance || 0)
        };
      }));
      return json({
        users,
        totalUsers: profilesSnap.size,
        gifts: giftsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }))
      });
    }

    if (action === "setStars") {
      const uid = String(body.uid || "");
      const delta = Number(body.delta);
      if (!uid || !Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 100000) {
        return json({ error: "Укажи пользователя и целое изменение Stars от 1 до 100000." }, 400);
      }
      const profileSnap = await db.collection("profiles").doc(uid).get();
      if (!profileSnap.exists) return json({ error: "Пользователь не найден." }, 404);
      const walletRef = db.collection("wallets").doc(uid);
      const balance = await db.runTransaction(async tx => {
        const snap = await tx.get(walletRef);
        const next = Number(snap.data()?.balance || 0) + delta;
        if (next < 0) throw new Error("Недостаточно Stars для такого списания.");
        tx.set(walletRef, { balance: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return next;
      });
      return json({ ok: true, balance });
    }

    if (action === "issueGift") {
      const recipientUid = String(body.recipientUid || "");
      const title = String(body.title || "").trim().slice(0, 60);
      const description = String(body.description || "").trim().slice(0, 300);
      if (!recipientUid || title.length < 2) return json({ error: "Выбери получателя и укажи название подарка." }, 400);
      const recipient = await db.collection("profiles").doc(recipientUid).get();
      if (!recipient.exists) return json({ error: "Получатель не найден." }, 404);
      const gift = await db.collection("gifts").add({
        recipientUid,
        title,
        description,
        kind: "collectible",
        issuedBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp()
      });
      return json({ ok: true, giftId: gift.id });
    }

    return json({ error: "Unknown admin action." }, 400);
  } catch (error) {
    console.error("LightB4g admin function:", error);
    const message = error?.message || "Admin service error.";
    if (message.includes("credentials are not configured")) return json({ error: "Админ-сервер ещё не настроен: добавь Firebase Admin credentials в Netlify." }, 503);
    if (message.includes("Недостаточно Stars")) return json({ error: message }, 400);
    return json({ error: "Не удалось выполнить запрос администратора." }, 500);
  }
};
