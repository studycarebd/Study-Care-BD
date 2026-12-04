
 // src/index.js
 // Study Care BD - Bulk Question Import API

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "Cache-Control": "no-store"
    }
  });

function clean(value) {
  return String(value || "").trim();
}

function parseBlocks(content) {
  return content
    .split(/^\s*---\s*$/m)
    .map(x => x.trim())
    .filter(Boolean);
}

function getField(text, label) {
  const regex = new RegExp(
    "^\\s*" + label + "\\s*:\\s*(.*?)\\s*$",
    "mi"
  );

  const match = text.match(regex);
  return match ? match[1].trim() : "";
}

function parseMCQ(block) {
  const question = getField(block, "প্রশ্ন");
  const answer = getField(block, "সঠিক উত্তর");
  const explanation = getField(block, "ব্যাখ্যা");

  const options = ["ক", "খ", "গ", "ঘ"].map(label => {
    const regex = new RegExp(
      "^\\s*" + label + "\\s*[).ঃ:]\\s*(.*?)\\s*$",
      "mi"
    );

    const match = block.match(regex);

    return {
      label,
      text: match ? match[1].trim() : ""
    };
  });

  if (!question) {
    throw new Error("MCQ প্রশ্ন পাওয়া যায়নি।");
  }

  if (options.some(x => !x.text)) {
    throw new Error("MCQ-এর চারটি অপশন পূরণ করতে হবে।");
  }

  if (!options.some(x => x.label === answer)) {
    throw new Error("সঠিক উত্তর ক/খ/গ/ঘ হতে হবে।");
  }

  return {
    question,
    answer,
    explanation,
    options
  };
}

function parseShort(block) {
  const question = getField(block, "প্রশ্ন");
  const answer = getField(block, "উত্তর");

  if (!question || !answer) {
    throw new Error("সংক্ষিপ্ত প্রশ্ন ও উত্তর দুটিই দিতে হবে।");
  }

  return {
    question,
    answer
  };
}

function parseCQ(block) {
  const stimulus = getField(block, "উদ্দীপক");

  if (!stimulus) {
    throw new Error("সৃজনশীল প্রশ্নের উদ্দীপক পাওয়া যায়নি।");
  }

  const parts = [];

  for (const label of ["ক", "খ", "গ", "ঘ"]) {
    const regex = new RegExp(
      "(?:^|\\n)\\s*" + label +
      "\\s*[).ঃ:]\\s*([^\\n]+)\\s*\\n\\s*উত্তর\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*[কখগঘ]\\s*[).ঃ:]|$)",
      "m"
    );

    const match = block.match(regex);

    if (!match) {
      throw new Error("সৃজনশীল প্রশ্নের " + label + " অংশ ও উত্তর পাওয়া যায়নি।");
    }

    parts.push({
      label,
      question: match[1].trim(),
      answer: match[2].trim(),
      marks: label === "ক" ? 1 : label === "খ" ? 2 : label === "গ" ? 3 : 4
    });
  }

  return {
    stimulus,
    parts
  };
}

async function importQuestions(request, env) {
  if (!env.DB) {
    return json({
      success: false,
      message: "D1 Database binding DB পাওয়া যায়নি।"
    }, 500);
  }

  const key = request.headers.get("X-Admin-Key");

  if (!env.ADMIN_API_KEY || key !== env.ADMIN_API_KEY) {
    return json({
      success: false,
      message: "Admin API Key ভুল অথবা সেট করা নেই।"
    }, 401);
  }

  let payload;

  try {
    payload = await request.json();
  } catch {
    return json({
      success: false,
      message: "সঠিক JSON তথ্য পাঠান।"
    }, 400);
  }

  const classLevel = clean(payload.class_level || payload.class);
  const subject = clean(payload.subject);
  const chapter = clean(payload.chapter);
  const type = clean(payload.question_type);
  const source = clean(payload.source);
  const difficulty = clean(payload.difficulty);
  const content = clean(payload.content);

  if (!classLevel || !subject || !chapter || !content) {
    return json({
      success: false,
      message: "শ্রেণি, বিষয়, অধ্যায় ও প্রশ্নের তথ্য প্রয়োজন।"
    }, 400);
  }

  if (!["mcq", "short", "cq"].includes(type)) {
    return json({
      success: false,
      message: "প্রশ্নের ধরন mcq, short অথবা cq হতে হবে।"
    }, 400);
  }

  const blocks = parseBlocks(content);

  if (!blocks.length || blocks.length > 500) {
    return json({
      success: false,
      message: "একবারে ১ থেকে ৫০০টি প্রশ্ন Import করা যাবে।"
    }, 400);
  }

  const parsed = [];

  try {
    for (const block of blocks) {
      let item;

      if (type === "mcq") {
        item = parseMCQ(block);
      } else if (type === "short") {
        item = parseShort(block);
      } else {
        item = parseCQ(block);
      }

      parsed.push(item);
    }
  } catch (error) {
    return json({
      success: false,
      message: error.message
    }, 400);
  }

  try {
    const statements = [];

    for (const item of parsed) {
      const questionText =
        type === "cq" ? "সৃজনশীল প্রশ্ন" : item.question;

      const stimulus = type === "cq" ? item.stimulus : null;

      const answer = type === "mcq"
        ? item.answer
        : type === "short"
        ? item.answer
        : null;

      const explanation = type === "mcq"
        ? item.explanation
        : null;

      const marks = type === "cq" ? 10 : 1;

      const insertQuestion = env.DB.prepare(`
        INSERT INTO questions (
          class_level,
          subject,
          chapter,
          question_type,
          question_text,
          stimulus,
          answer,
          explanation,
          marks,
          source,
          difficulty,
          is_active,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
        RETURNING id
      `).bind(
        classLevel,
        subject,
        chapter,
        type,
        questionText,
        stimulus,
        answer,
        explanation,
        marks,
        source,
        difficulty
      );

      const inserted = await insertQuestion.first();

      if (!inserted || !inserted.id) {
        throw new Error("Question ID তৈরি হয়নি।");
      }

      const questionId = inserted.id;

      if (type === "mcq") {
        for (const option of item.options) {
          statements.push(
            env.DB.prepare(`
              INSERT INTO options (
                question_id,
                option_label,
                option_text,
                is_correct
              )
              VALUES (?, ?, ?, ?)
            `).bind(
              questionId,
              option.label,
              option.text,
              option.label === item.answer ? 1 : 0
            )
          );
        }
      }

      if (type === "cq") {
        for (const part of item.parts) {
          statements.push(
            env.DB.prepare(`
              INSERT INTO cq_parts (
                question_id,
                part_label,
                part_question,
                part_answer
              )
              VALUES (?, ?, ?, ?)
            `).bind(
              questionId,
              part.label,
              part.question,
              part.answer
            )
          );
        }
      }
    }

    if (statements.length) {
      await env.DB.batch(statements);
    }

    return json({
      success: true,
      message: "সব প্রশ্ন সফলভাবে Import হয়েছে।",
      imported: parsed.length,
      question_type: type,
      class_level: classLevel,
      subject,
      chapter
    });

  } catch (error) {
    return json({
      success: false,
      message: "Database Error: " + error.message
    }, 500);
  }
}

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" &&
        url.pathname === "/api/status") {
      return json({
        success: true,
        project: "Study Care BD",
        platform: "Class 6-10 & SSC",
        message: "Worker API is running"
      });
    }

    if (request.method === "POST" &&
        url.pathname === "/api/import") {
      return importQuestions(request, env);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response(
      "Study Care BD Worker is running!",
      { status: 200 }
    );
  }
};

export default worker;
