const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const API_SECRET = process.env.NEXT_PUBLIC_API_SECRET || "";

async function fetchAPI(path: string, options: RequestInit = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_SECRET}`,
      ...options.headers,
    },
  });
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
}

export const api = {
  // Tasks
  getTasks: (params?: Record<string, string>) => {
    const qs = params ? "?" + new URLSearchParams(params).toString() : "";
    return fetchAPI(`/api/tasks${qs}`);
  },
  getTask: (id: string) => fetchAPI(`/api/tasks/${id}`),
  getTaskLogs: (id: string) => fetchAPI(`/api/tasks/${id}/logs`),
  createTask: (data: any) => fetchAPI("/api/tasks", { method: "POST", body: JSON.stringify(data) }),

  // Approvals
  approve: (taskId: string, approved: boolean, message?: string) =>
    fetchAPI("/api/approvals", { method: "POST", body: JSON.stringify({ taskId, approved, message }) }),

  // Agents
  getAgents: () => fetchAPI("/api/agents"),

  // Stats
  getStats: () => fetchAPI("/api/stats"),

  // Leads
  getLeads: (params?: Record<string, string>) => {
    const qs = params ? "?" + new URLSearchParams(params).toString() : "";
    return fetchAPI(`/api/leads${qs}`);
  },

  // Campaigns
  getCampaigns: () => fetchAPI("/api/campaigns"),

  // Health
  getHealth: () => fetchAPI("/health"),
};

export function createWebSocket(): WebSocket {
  const wsUrl = API_URL.replace("http", "ws") + "/ws";
  return new WebSocket(wsUrl);
}
