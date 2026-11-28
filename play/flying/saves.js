"use strict";

window.CapeFlight.openSaves = async function () {
  const native = window.webkit?.messageHandlers?.flightSave;
  // The standalone website uses IndexedDB. The app sends every save to the native store.
  const db = native || !window.indexedDB ? null : await new Promise(resolve => {
    try {
      const open = window.indexedDB.open("BrainDrainFlying", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("records");
      open.onsuccess = () => resolve(open.result);
      open.onerror = open.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });

  function browserRecord(key, update) {
    if (!db) return Promise.resolve(null);
    return new Promise(resolve => {
      try {
        const transaction = db.transaction("records", update ? "readwrite" : "readonly");
        const records = transaction.objectStore("records");
        const read = records.get(key);
        let result;
        read.onsuccess = () => {
          result = read.result;
          if (update) {
            result = update(result);
            records.put(result, key);
          }
        };
        transaction.oncomplete = () => resolve(result ?? null);
        transaction.onabort = transaction.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  /** Today as a local calendar day, "YYYY-MM-DD", as the native store counts it. */
  const localDay = (date = new Date()) =>
    date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  function empty() { return {schoolCleared:0, fogBest:{}, learningMode:true, parentNoticeSeen:false,
    mathProgress:{level:1,recent:[],answered:0}, highestMathLevel:1, correctTotal:0, biometricUnlock:false, credits:0, upgrades:{}, lastUpgradeDay:""}; }

  async function post(message) {
    if (native) {
      try { return await native.postMessage(message); } catch { return null; }
    }
    if (message.action === "get") return browserRecord("flight");
    return browserRecord("flight", prior => {
      const record = {...empty(),...prior};
      const {key, value} = message;
      if (key === "schoolCleared" && value === record.schoolCleared + 1) record.schoolCleared = value;
      if (["learningMode","parentNoticeSeen","biometricUnlock"].includes(key) && typeof value==="boolean") record[key]=value;
      // Same rule as the native store: { level 1 to the top level, recent: up to 40 booleans, answered 0–280 },
      // one level at a time.
      if (key==="mathProgress" && value && Object.keys(value).sort().join()==="answered,level,recent" &&
          Number.isInteger(value.level) && value.level>=1 && value.level<=BDR.data.mathLevels.length &&
          // A save from the old ten-level ladder has neither; the page moved it, so any level follows it.
          (!("answered" in (record.mathProgress ?? {}) || "days" in (record.mathProgress ?? {})) || Math.abs(value.level-record.mathProgress.level)<=1) &&
          Array.isArray(value.recent) && value.recent.length<=BDR.data.mathProgress.up.of && value.recent.every(v=>typeof v==="boolean") &&
          Number.isInteger(value.answered) && value.answered>=0 && value.answered<=BDR.quiz.questionsToMove()) {
        record.mathProgress={level:value.level,recent:value.recent,answered:value.answered};
        record.highestMathLevel=Math.max(record.highestMathLevel,value.level);
      }
      if (key==="correctTotal" && Number.isSafeInteger(value) && value>=0) record.correctTotal=Math.max(record.correctTotal,value);
      // A parent's level choice, as in the native store: any level, a fresh count, earned planes kept.
      if (key==="mathLevelSet" && Number.isInteger(value) && value>=1 && value<=BDR.data.mathLevels.length) {
        record.mathProgress={level:value,recent:[],answered:0};
        record.highestMathLevel=Math.max(record.highestMathLevel,value);
      }
      // Hangar, as in the native store: credits in range; upgrades merged per plane, one step at a time, never down,
      // exactly one step per write and one write a day.
      if (key==="credits" && Number.isInteger(value) && value>=0 && value<=BDR.data.credits.max) record.credits=value;
      if (key==="upgrades" && value && Object.keys(value).length && Object.entries(value).every(([plane,parts])=>
          BDR.data.planes.some(p=>p.id===plane) && parts && Object.keys(parts).sort().join()===BDR.data.upgrades.parts.map(p=>p.id).sort().join() &&
          Object.entries(parts).every(([part,n])=>{const before=record.upgrades?.[plane]?.[part]??0;
            return Number.isInteger(n) && n>=before && n-before<=1 && n<=BDR.data.upgrades.steps;})) &&
          record.lastUpgradeDay!==localDay() && Object.entries(value).reduce((sum,[plane,parts])=>sum+
            Object.entries(parts).reduce((n,[part,step])=>n+step-(record.upgrades?.[plane]?.[part]??0),0),0)===1) {
        record.upgrades={...record.upgrades,...value};
        record.lastUpgradeDay=localDay();
      }
      if (key === "settings") record.settings = value;
      // Daily ring course, as in the native store: merged by day, a day replaced only by more flights, 400 days kept.
      if (key === "dailyRings" && value && typeof value === "object") {
        const days = window.CapeFlight.dailyRings.normalize(value);
        if (Object.keys(days).length === Object.keys(value).length) {
          let history = {...record.dailyRings};
          for (const [day, entry] of Object.entries(days))
            if (entry.flights > (history[day]?.flights ?? 0)) history = window.CapeFlight.dailyRings.withEntry(history, day, entry);
          record.dailyRings = history;
        }
      }
      if (key === "dailyBest" && (!record.dailyBest || value.day > record.dailyBest.day ||
          (value.day === record.dailyBest.day && value.score > record.dailyBest.score))) record.dailyBest = value;
      if (key === "fogBest") record.fogBest[value.course] = Math.max(record.fogBest[value.course] ?? 0, value.score);
      return record;
    });
  }

  return {
    initial: await post({action:"get"}) || empty(),
    set: (key, value) => post({action:"set", key, value}),
    readWebsiteGhost: course => browserRecord("ghost."+course),
    saveWebsiteGhost: (course, run) => browserRecord("ghost."+course, old => old && old.time <= run.time ? old : run)
  };
};
