// Integração com o Kommo CRM (API v4). Cria o lead + contato no funil.
// Token de longa duração gerado em: Kommo -> Configurações -> Integrações.
function cfg() {
  const subdomain = process.env.KOMMO_SUBDOMAIN; // ex.: "advleads"
  const token = process.env.KOMMO_ACCESS_TOKEN;
  if (!subdomain || !token) return null;
  return { base: `https://${subdomain}.kommo.com/api/v4`, token };
}

// Cria um lead "complexo" (lead + contato numa chamada). Retorna o lead_id do
// Kommo ou null se as credenciais não estiverem configuradas / falhar.
// Nunca lança — falha de CRM não pode derrubar a captação.
export async function createKommoLead({ name, phone, email, area, faturamento, isMql }) {
  const c = cfg();
  if (!c) return { skipped: true, reason: "KOMMO_* ausentes" };

  const contactFields = [];
  if (phone) {
    contactFields.push({
      field_code: "PHONE",
      values: [{ value: phone, enum_code: "WORK" }],
    });
  }
  if (email) {
    contactFields.push({
      field_code: "EMAIL",
      values: [{ value: email, enum_code: "WORK" }],
    });
  }

  const tags = [{ name: isMql ? "MQL" : "Lead" }];
  if (area) tags.push({ name: area });

  const body = [
    {
      name: `${name || "Lead"} — ${area || "advogado"}`,
      _embedded: {
        contacts: [{ name: name || "Lead", custom_fields_values: contactFields }],
        tags,
      },
    },
  ];

  try {
    const res = await fetch(`${c.base}/leads/complex`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${c.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, status: res.status, body: text };
    const data = JSON.parse(text);
    const leadId = Array.isArray(data) ? data[0]?.id : null;
    return { ok: true, leadId };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
