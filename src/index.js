
// Study Care BD - Bulk Question Import API
// File: src/index.js

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });

function clean(value) {
  return String(value || "").trim();
}

// Split records using a line containing only ---
function splitRecords(content) {
  return clean(content)
    .split(/^\s*---\s*$/m)
    .map(x => x.trim())
    .filter(Boolean);
}

// Read MCQ fields
function parseMCQ(block) {
  const fields = {};
  let current = "";

  for (const line of block.split(/\r?\n/)) {
    const match = line.match(
      /^\s*(প্রশ্ন|ক|খ|গ|ঘ|সঠিক উত্তর|ব্যাখ্যা)\s*[:：)]\s*(.*)$/u
    );

    if (match) {
      current = match[1];
      fields[current] = match[2].trim();
    } else if (current && line.trim()) {
      fields[current] += "\n" + line.trim();
    }
  }

  const correct = clean(fields["সঠিক উত্তর"])
    .replace(/[).।]/g, "")
    .trim();

  const options = ["ক", "খ", "গ", "ঘ"].map(label => ({
    label,
    text: clean(fields[label])
  }));

  if (!clean(fields["প্রশ্ন"])) {
    throw new Error("প্রশ্ন পাওয়া যায়নি");
  }

  if (options.some(o => !o.text)) {
    throw new Error("চারটি অপশন সম্পূর্ণ নয়");
  }

  if (!["ক", "খ", "গ", "ঘ"].includes(correct)) {
    throw new Error("সঠিক উত্তর ক/খ/গ/ঘ হতে হবে");
  }

  return {
    question: clean(fields["প্রশ্ন"]),
    answer: correct,
    explanation: clean(fields["ব্যাখ্যা"]),
    options
  };
}

// Read short question
function parseShort(block) {
  const fields = {};
  let current = "";

  for (const line of block.split(/\r?\n/)) {
    const match = line.match(/^\s*(প্রশ্ন|উত্তর)\s*[:：]\s*(.*)$/u);

    if (match) {
      current = match[1];
      fields[current] = match[2].trim();
    } else if (current && line.trim()) {
      fields[current] += "\n" + line.trim();
    }
  }

  if (!clean(fields["প্রশ্ন"]) || !clean(fields["উত্তর"])) {
    throw new Error("প্রশ্ন অথবা উত্তর অনুপস্থিত");
  }

  return {
    question: clean(fields["প্রশ্ন"]),
    answer: clean(fields["উত্তর"])
  };
}

// Read creative question
function parseCQ(block) {
  const lines = block.split(/\r?\n/);
  let stimulus = "";
  let currentPart = null;
  let mode = "stimulus";
  const parts = [];
  const labels = ["ক", "খ", "গ", "ঘ"];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const stimulusMatch = line.match(/^উদ্দীপক\s*[:：]\s*(.*)$/u);
    if (stimulusMatch) {
      mode = "stimulus";
      stimulus = stimulusMatch[1];
      continue;
    }

    const partMatch = line.match(/^([কখগঘ])\s*[):：]\s*(.*)$/u);
    if (partMatch) {
      currentPart = {
        label: partMatch[1],
        question: partMatch[2].trim(),
        answer: ""
      };
      parts.push(currentPart);
      mode = "question";
      continue;
    }

    const answerMatch = line.match(/^উত্তর\s*[:：]\s*(.*)$/u);
    if (answerMatch && currentPart) {
      mode = "answer";
      currentPart.answer = answerMatch[1].trim();
      continue;
    }

    if (mode === "stimulus") {
      stimulus += (stimulus ? "\n" : "") + line;
    } else if (currentPart && mode === "question") {
      currentPart.question += "\n" + line;
    } else if (currentPart && mode === "answer") {
      currentPart.answer += "\n" + line;
    }
  }

  if (!stimulus.trim()) {
    throw new Error("উদ্দীপক পাওয়া যায়নি");
  }

  if (
    parts.length !== 4 ||
    parts.some((p, i) =>
      p.label !== labels[i] ||
      !p.question.trim() ||
      !p.answer.trim()
    )
  ) {
    throw new Error("ক/খ/গ/ঘ চারটি প্রশ্ন ও উত্তর সম্পূর্ণ দিন");
  }

  return {
    question: "উদ্দীপকভিত্তিক সৃজনশীল প্রশ্ন",
    stimulus: stimulus.trim(),
    parts
  };
}

function parseQuestions(type, content) {
  const records = splitRecords(content);

  if (!records.length) {
    throw new Error("কোনো প্রশ্ন পাওয়া যায়নি");
  }

  if (records.length > 500) {
    throw new Error("একবারে সর্বোচ্চ ৫০০টি প্রশ্ন আমদানি করা যাবে");
  }

  return records.map((block, index) => {
    try {
      if (type === "mcq") return parseMCQ(block);
      if (type === "short") return parseShort(block);
      if (type === "cq") return parseCQ(block);

      throw new Error("অবৈধ প্রশ্নের ধরন");
    } catch (error) {
      throw new Error(
        "প্রশ্ন নম্বর " + (index + 1) + ": " + error.message
      );
    }
  });
}

async function importQuestions(request, env) {
  if (!env.DB) {
    return json({ success: false, message: "D1 binding DB পাওয়া যায়নি" }, 500);
  }

  if (!env.ADMIN_API_KEY) {
    return json({ success: false, message: "ADMIN_API_KEY সেট করা হয়নি" }, 500);
  }

  const suppliedKey =
    request.headers.get("X-Admin-Key") ||
    request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");

  if (suppliedKey !== env.ADMIN_API_KEY) {
    return json({ success: false, message: "অনুমতি নেই: ভুল Admin API Key" }, 401);
  }

  let data;

  try {
    data = await request.json();
  } catch {
    return json({ success: false, message: "সঠিক JSON পাঠান" }, 400);
  }

  const className = clean(data.class);
  const subject = clean(data.subject);
  const chapter = clean(data.chapter);
  const type = clean(data.question_type);
  const source = clean(data.source) || "textbook";
  const difficulty = clean(data.difficulty) || "medium";
  const content = clean(data.content);

  if (!className || !subject || !chapter || !content) {
    return json({
      success: false,
      message: "শ্রেণি, বিষয়, অধ্যায় ও প্রশ্নের লেখা আবশ্যক"
    }, 400);
  }

  if (!["mcq", "short", "cq"].includes(type)) {
    return json({ success: false, message: "প্রশ্নের ধরন সঠিক নয়" }, 400);
  }

  let questions;

  try {
    questions = parseQuestions(type, content);
  } catch (error) {
    return json({ success: false, message: error.message }, 400);
  }

  let imported = 0;
  let duplicates = 0;
  const errors = [];
  const childStatements = [];

  try {
    for (const q of questions) {
      // Prevent duplicate questions within the same class,
      // subject, chapter and question type.
      const duplicate = await env.DB.prepare(`
        SELECT id FROM questions
        WHERE class = ? AND subject = ? AND chapter = ?
          AND question_type = ? AND question_text = ?
        LIMIT 1
      `).bind(
        className, subject, chapter, type, q.question, q.stimulus || ""
      ).first();

      if (duplicate) {
        duplicates++;
        continue;
      }

      const result = await env.DB.prepare(`
        INSERT INTO questions
        (class, subject, chapter, question_type, question_text,
         stimulus, answer, explanation, marks, source,
         difficulty, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).bind(
        className,
        subject,
        chapter,
        type,
        q.question,
        q.stimulus || null,
        q.answer || null,
        q.explanation || null,
        1,
        source,
        difficulty
      ).run();

      const questionId = result.meta?.last_row_id;

      if (!questionId) {
        throw new Error("প্রশ্নের ID পাওয়া যায়নি");
      }

      if (type === "mcq") {
        for (const option of q.options) {
          childStatements.push(
            env.DB.prepare(`
              INSERT INTO mcq_options
              (question_id, option_label, option_text, is_correct)
              VALUES (?, ?, ?, ?)
            `).bind(
              questionId,
              option.label,
              option.text,
              option.label === q.answer ? 1 : 0
            )
          );
        }
      }

      if (type === "cq") {
        for (const part of q.parts) {
          childStatements.push(
            env.DB.prepare(`
              INSERT INTO cq_parts
              (question_id, part_label, part_question, part_answer, marks)
              VALUES (?, ?, ?, ?, ?)
            `).bind(
              questionId,
              part.label,
              part.question,
              part.answer,
              1
            )
          );
        }
      }

      imported++;
    }

    // Save related MCQ options and creative parts.
    for (let i = 0; i < childStatements.length; i += 100) {
      await env.DB.batch(childStatements.slice(i, i + 100));
    }

    return json({
      success: true,
      message: "প্রশ্ন আমদানি সম্পন্ন",
      question_type: type,
      total: questions.length,
      imported,
      duplicates,
      failed: errors.length,
      errors
    });

  } catch (error) {
    return json({
      success: false,
      message: "Database সংরক্ষণে সমস্যা: " + error.message,
      imported,
      duplicates
    }, 500);
  }
}

const index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key, Authorization"
        }
      });
    }

    if (url.pathname === "/api/status" && request.method === "GET") {
      return json({
        success: true,
        project: "Study Care BD",
        platform: "Class 6-10 & SSC",
        database: env.DB ? "Connected" : "Not connected",
        import_api: "Ready"
      });
    }

    if (url.pathname === "/api/import" && request.method === "POST") {
      return importQuestions(request, env);
    }

    if (url.pathname === "/api/questions" && request.method === "GET") {
      if (!env.DB) {
        return json({ success: false, message: "Database সংযুক্ত নয়" }, 500);
      }

      const type = clean(url.searchParams.get("type"));
      const className = clean(url.searchParams.get("class"));
      const subject = clean(url.searchParams.get("subject"));
      const chapter = clean(url.searchParams.get("chapter"));

      let query = `
        SELECT id, class, subject, chapter, question_type,
               question_text, stimulus, answer, explanation,
               marks, source, difficulty
        FROM questions WHERE is_active = 1
      `;
      const params = [];

      if (type) {
        query += " AND question_type = ?";
        params.push(type);
      }
      if (className) {
        query += " AND class = ?";
        params.push(className);
      }
      if (subject) {
        query += " AND subject = ?";
        params.push(subject);
      }
      if (chapter) {
        query += " AND chapter = ?";
        params.push(chapter);
      }

      query += " ORDER BY id DESC LIMIT 100";

      const result = await env.DB.prepare(query).bind(...params).all();

      return json({
        success: true,
        total: result.results.length,
        questions: result.results
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Study Care BD Worker is running!", {
      status: 200
    });
  }
};

export default index_default;
