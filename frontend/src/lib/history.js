// Transfer history sirf is device ke localStorage mein rehti hai (server par kuch save nahi hota).
const KEY = "nhss-history";
const MAX = 20;

export function readHistory() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

export function addHistory(receipt, role) {
  const entry = {
    id: receipt.id,
    role,
    at: receipt.createdAt,
    names: receipt.files.map((f) => f.name).slice(0, 3),
    count: receipt.files.length,
    totalBytes: receipt.totalBytes,
  };
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify([entry, ...readHistory()].slice(0, MAX)),
    );
  } catch {
    /* storage band ho to history skip */
  }
}
