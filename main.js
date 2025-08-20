const fetch = require("node-fetch");
const FormData = require("form-data");
const config = require("./config.json");

const MESSAGE_COUNT = 1000;
const MAX_BATCHES = 20;

const WORKSPACE = config.workspace;
const CHANNEL = config.targetChannelId;
const USER = config.currentUserId;
const TOKEN = config.token;
const COOKIE = config.cookie;

if (!WORKSPACE || !CHANNEL || !USER || !TOKEN || !COOKIE) {
  console.log("Please config your workspace information in config.json!");
  return;
}

const delay = async function (time) {
  return new Promise((resolve, _) => {
    setTimeout(resolve, time);
  });
};

const getThreadMessages = async (threadTs) => {
  try {
    const threadForm = new FormData();
    threadForm.append("token", TOKEN);
    threadForm.append("channel", CHANNEL);
    threadForm.append("ts", threadTs);
    threadForm.append("limit", "1000");

    const response = await fetch(
      "https://" + WORKSPACE + "/api/conversations.replies",
      {
        headers: {
          accept: "*/*",
          "cache-control": "no-cache",
          pragma: "no-referrer",
          cookie: COOKIE,
        },
        referrerPolicy: "no-referrer",
        body: threadForm,
        method: "POST",
      }
    );

    const json = await response.json();

    if (!json.ok) {
      console.log(`Error fetching thread ${threadTs}:`, json.error);
      return [];
    }

    return json.messages || [];
  } catch (error) {
    console.log(`Error fetching thread ${threadTs}:`, error.message);
    return [];
  }
};

const deleteMessage = async (ts) => {
  try {
    const deleteForm = new FormData();
    deleteForm.append("token", TOKEN);
    deleteForm.append("channel", CHANNEL);
    deleteForm.append("ts", ts);

    const res = await fetch("https://" + WORKSPACE + "/api/chat.delete", {
      headers: {
        accept: "*/*",
        "cache-control": "no-cache",
        pragma: "no-cache",
        cookie: COOKIE,
      },
      referrerPolicy: "no-referrer",
      body: deleteForm,
      method: "POST",
    });

    const ret = await res.json();

    if (ret.ok) {
      console.log(`✅ Deleted message ${ts}`);
    } else {
      console.log(`❌ Failed to delete message ${ts}:`, ret.error);
    }

    return ret;
  } catch (error) {
    console.log(`❌ Error deleting message ${ts}:`, error.message);
    return { ok: false, error: error.message };
  }
};

const getMessages = async (latest = null) => {
  const historyFetchForm = new FormData();
  historyFetchForm.append("token", TOKEN);
  historyFetchForm.append("channel", CHANNEL);
  historyFetchForm.append("limit", MESSAGE_COUNT + "");
  historyFetchForm.append("oldest", "0");

  if (latest) {
    historyFetchForm.append("latest", latest);
  } else {
    historyFetchForm.append("latest", Date.now() / 1000 + "");
  }

  const data = await fetch(
    "https://" + WORKSPACE + "/api/conversations.history",
    {
      headers: {
        accept: "*/*",
        "cache-control": "no-cache",
        pragma: "no-cache",
        cookie: COOKIE,
      },
      referrerPolicy: "no-referrer",
      body: historyFetchForm,
      method: "POST",
    }
  );

  return await data.json();
};

(async () => {
  let hasMore = true;
  let latest = null;
  let batchCount = 0;
  const processedThreads = new Set();
  let totalDeleted = 0;

  console.log("🚀 Starting message deletion process...");

  while (hasMore && batchCount < MAX_BATCHES) {
    console.log(`\n📦 Processing batch ${batchCount + 1}/${MAX_BATCHES}...`);

    const json = await getMessages(latest);

    if (!json.ok) {
      console.log("❌ Error fetching messages:", json.error);
      break;
    }

    if (!json.messages || json.messages.length === 0) {
      console.log("✅ No more messages found.");
      break;
    }

    console.log(`📨 Found ${json.messages.length} messages in this batch`);

    for (let msg of json.messages) {
      const ts = msg.ts;

      if (msg.user === USER) {
        await delay(500);
        const result = await deleteMessage(ts);
        if (result.ok) totalDeleted++;
      }

      if (msg.reply_count && msg.reply_count > 0 && !processedThreads.has(ts)) {
        console.log(
          `🧵 Processing thread starting at ${ts} with ${msg.reply_count} replies`
        );
        processedThreads.add(ts);

        await delay(500);
        const threadMessages = await getThreadMessages(ts);

        if (threadMessages.length > 0) {
          console.log(`   Found ${threadMessages.length} messages in thread`);

          for (let i = 0; i < threadMessages.length; i++) {
            const threadMsg = threadMessages[i];

            if (i === 0 && threadMsg.user === USER) {
              continue;
            }

            if (threadMsg.user === USER) {
              await delay(500);
              const result = await deleteMessage(threadMsg.ts);
              if (result.ok) {
                totalDeleted++;
                console.log(`   ✅ Deleted reply in thread`);
              }
            }
          }
        }
      }
    }

    hasMore = json.has_more;

    if (hasMore && json.messages.length > 0) {
      latest = json.messages[json.messages.length - 1].ts;
      console.log(`⏭️  Next batch will start from timestamp: ${latest}`);
    }

    batchCount++;

    console.log(`📊 Messages deleted so far: ${totalDeleted}`);

    if (hasMore && batchCount < MAX_BATCHES) {
      console.log("⏳ Waiting 2 seconds before next batch...");
      await delay(2000);
    }
  }

  if (batchCount >= MAX_BATCHES) {
    console.log(
      `\n⚠️  Reached maximum batch limit (${MAX_BATCHES}). Run script again to delete older messages.`
    );
  }

  console.log(`\n🎉 Finished! Total messages deleted: ${totalDeleted}`);
})();
