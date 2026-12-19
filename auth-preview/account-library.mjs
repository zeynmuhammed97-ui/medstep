import { collection, connectFirestoreEmulator, getDocs, getFirestore, limit, query, where } from "firebase/firestore/lite";
import { FIRESTORE_HOST, FIRESTORE_PORT } from "./preview-config.mjs";
import { readAssessments } from "./study-assessments.mjs";
import { readPlan } from "./study-plans.mjs";

const previews = {
  cards: documents => documents.map(doc => doc.get("question")),
  lectures: documents => documents.map(doc => doc.get("name")),
  quizzes: documents => readAssessments("quizzes", documents).map(record => record.title),
  results: documents => readAssessments("results", documents).map(record => `${record.title} (${record.score}/${record.total})`),
  studyPlans: documents => documents.map(doc => readPlan(doc)?.title)
};
const databases = new WeakSet();

export async function loadLibraryPreview(auth, user, category, useEmulator) {
  const db = getFirestore(auth.app);
  if (useEmulator && !databases.has(db)) {
    connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT);
    databases.add(db);
  }
  const path = collection(db, "students", user.uid, category);
  const constraints = category === "studyPlans" ? [where("kind", "==", "plan"), limit(8)] : [limit(8)];
  const snapshot = await getDocs(query(path, ...constraints));
  return previews[category](snapshot.docs).filter(title => typeof title === "string" && title.trim());
}
