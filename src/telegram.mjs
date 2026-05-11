export async function resolveTelegramChatId(token) {
  if (process.env.TELEGRAM_CHAT_ID) {
    return process.env.TELEGRAM_CHAT_ID;
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    const payload = await response.json();
    const updates = Array.isArray(payload.result) ? payload.result : [];
    const latest = updates
      .map((update) => update.message?.chat?.id || update.channel_post?.chat?.id)
      .filter(Boolean)
      .at(-1);

    return latest ? String(latest) : null;
  } catch (error) {
    console.log(`telegram: unable to resolve chat id: ${error.message}`);
    return null;
  }
}

export async function sendTelegramMessage(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_API_KEY || process.env.API_KEY;

  if (!token) {
    return false;
  }

  const chatId = await resolveTelegramChatId(token);

  if (!chatId) {
    console.log('telegram: no chat id found. Send any message to the bot or set TELEGRAM_CHAT_ID.');
    return false;
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 3900),
        disable_web_page_preview: true
      })
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok || payload.ok === false) {
      console.log(`telegram: send failed: ${payload.description || response.statusText}`);
      return false;
    }

    return true;
  } catch (error) {
    console.log(`telegram: send failed: ${error.message}`);
    return false;
  }
}
