import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { deleteApp, initializeApp } from "firebase/app";
import {
  applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, getIdTokenResult,
  initializeAuth, inMemoryPersistence, reload, sendEmailVerification, signOut
} from "firebase/auth";
import {
  collection, collectionGroup, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs,
  getFirestore, setDoc, updateDoc, writeBatch
} from "firebase/firestore/lite";
import { EMULATOR_ORIGIN, FIRESTORE_HOST, FIRESTORE_PORT, PROJECT_ID } from "./preview-config.mjs";

const datasets = ["lectures", "cards", "quizzes", "results", "studyPlans", "notes"];
const clients = [];
let first, second, unverified, guest;
const payload = { title: "محتوى تجريبي" };

function createClient() {
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" }, randomUUID());
  clients.push(app);
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, EMULATOR_ORIGIN, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT);
  return { auth, db };
}

async function student(verifyEmail) {
  const client = createClient();
  const email = randomUUID() + "@example.test";
  const { user } = await createUserWithEmailAndPassword(client.auth, email, "Study-Test-Password-Only!");
  if (verifyEmail) {
    await sendEmailVerification(user);
    const reply = await fetch(EMULATOR_ORIGIN + "/emulator/v1/projects/" + PROJECT_ID + "/oobCodes");
    assert.ok(reply.ok);
    const { oobCodes } = await reply.json();
    const code = oobCodes.find(item => item.email === email && item.requestType === "VERIFY_EMAIL");
    assert.ok(code);
    await applyActionCode(client.auth, code.oobCode);
    await reload(user);
  }
  assert.equal((await getIdTokenResult(user, true)).claims.email_verified, verifyEmail);
  return { ...client, uid: user.uid };
}

const record = (client, owner, dataset, id = "fixture") =>
  doc(client.db, "students", owner.uid, dataset, id);
const records = (client, owner, dataset) => collection(client.db, "students", owner.uid, dataset);

const deny = operation => assert.rejects(operation, error => error.code === "permission-denied");

before(async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, FIRESTORE_HOST + ":" + FIRESTORE_PORT);
  [first, second, unverified] = await Promise.all([student(true), student(true), student(false)]);
  guest = createClient();
  assert.notEqual(first.uid, second.uid);
}, { timeout: 20000 });

after(async () => { await Promise.all(clients.map(deleteApp)); });

test("two verified students own independent records in all six study collections", async () => {
  for (const dataset of datasets) {
    const firstDoc = record(first, first, dataset);
    const secondDoc = record(second, second, dataset);
    await Promise.all([
      setDoc(firstDoc, { title: "first " + dataset }),
      setDoc(secondDoc, { title: "second " + dataset })
    ]);
    assert.equal((await getDoc(firstDoc)).data().title, "first " + dataset);
    assert.equal((await getDoc(secondDoc)).data().title, "second " + dataset);
    await updateDoc(firstDoc, { title: "updated " + dataset });
    const listed = await getDocs(records(first, first, dataset));
    assert.equal(listed.size, 1);
    assert.equal(listed.docs[0].data().title, "updated " + dataset);
    await deleteDoc(firstDoc);
    assert.equal((await getDoc(firstDoc)).exists(), false);
    assert.equal((await getDoc(secondDoc)).exists(), true);
  }
});

test("cross-account reading, listing, creation, editing and deletion are denied", async () => {
  for (const dataset of datasets) {
    await deny(getDoc(record(first, second, dataset)));
    await deny(getDocs(records(first, second, dataset)));
    await deny(setDoc(record(first, second, dataset, "new"), payload));
    await deny(updateDoc(record(first, second, dataset), payload));
    await deny(deleteDoc(record(first, second, dataset)));
    assert.equal((await getDoc(record(second, second, dataset))).data().title, "second " + dataset);
  }
  await deny(getDoc(record(second, first, "notes")));
});

test("an unauthenticated browser and an unverified account have no study access", async () => {
  await Promise.all([
    deny(getDoc(record(guest, second, "notes"))),
    deny(getDocs(records(guest, second, "notes"))),
    deny(setDoc(record(guest, second, "notes"), payload)),
    deny(getDoc(record(unverified, second, "notes"))),
    deny(getDocs(records(unverified, unverified, "notes"))),
    deny(setDoc(record(unverified, unverified, "notes"), payload))
  ]);
});

test("collection-group queries and undeclared paths cannot expose private data or change project roles", async () => {
  await Promise.all([
    deny(getDocs(collectionGroup(first.db, "notes"))),
    deny(getDocs(collection(first.db, "students"))),
    deny(getDoc(doc(first.db, "students", first.uid))),
    deny(setDoc(record(first, first, "settings"), payload)),
    deny(setDoc(doc(first.db, "roles", first.uid), { admin: true })),
    deny(setDoc(doc(first.db, "publicLibrary", "student-publication"), payload)),
    deny(getDocs(collection(first.db, "publicLibrary")))
  ]);
});

test("a batch containing a cross-account write fails without changing either student's data", async () => {
  const own = record(first, first, "notes", "batch-check");
  const other = record(first, second, "notes");
  const batch = writeBatch(first.db);
  batch.set(own, payload);
  batch.update(other, { title: "do not apply" });
  await deny(batch.commit());
  assert.equal((await getDoc(own)).exists(), false);
  assert.equal((await getDoc(record(second, second, "notes"))).data().title, "second notes");
});

test("the same client loses access immediately after sign-out", async () => {
  const note = record(second, second, "notes");
  assert.equal((await getDoc(note)).exists(), true);
  await signOut(second.auth);
  await deny(getDoc(note));
  await deny(setDoc(note, payload));
});
