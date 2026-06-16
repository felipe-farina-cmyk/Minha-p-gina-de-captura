// Envio de eventos para o Meta via Conversions API (CAPI), direto no Graph API.
const GRAPH_VERSION = "v23.0";

// Dispara UM evento padrão (Lead / SubmitApplication / Purchase) via CAPI.
// Retorna { ok, status, body }. Nunca lança — captura de lead não pode quebrar
// por causa de uma falha de tracking.
export async function sendMetaEvent({
  eventName,
  eventId,
  userData,
  eventSourceUrl,
  customData = {},
  eventTime = Math.floor(Date.now() / 1000),
}) {
  const pixelId = process.env.META_PIXEL_ID;
  const token = process.env.META_CAPI_ACCESS_TOKEN;
  if (!pixelId || !token) {
    return { ok: false, skipped: true, reason: "META_PIXEL_ID/TOKEN ausentes" };
  }

  const event = {
    event_name: eventName,
    event_time: eventTime,
    action_source: "website",
    event_id: eventId,
    user_data: userData,
    custom_data: customData,
  };
  if (eventSourceUrl) event.event_source_url = eventSourceUrl;

  const payload = { data: [event] };
  const testCode = process.env.META_TEST_EVENT_CODE;
  if (testCode) payload.test_event_code = testCode;

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events?access_token=${encodeURIComponent(token)}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.text();
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
