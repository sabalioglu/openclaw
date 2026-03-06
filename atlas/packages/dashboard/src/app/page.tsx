"use client";

import { useEffect, useState } from "react";
import { api, createWebSocket } from "@/lib/api";
import { Sidebar } from "@/components/sidebar";
import { StatsCards } from "@/components/stats-cards";
import { TaskList } from "@/components/task-list";
import { AgentList } from "@/components/agent-list";
import { CreateTaskModal } from "@/components/create-task-modal";
import { ActivityFeed } from "@/components/activity-feed";

interface Stats {
  queue: { waiting: number; active: number; completed: number; failed: number };
  tasks: { total: string; completed: string; failed: string; running: string; pending: string };
  leads: { total: string; avg_score: string };
  agents: number;
}

export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [activities, setActivities] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<"overview" | "tasks" | "agents" | "leads" | "campaigns">("overview");
  const [showCreateTask, setShowCreateTask] = useState(false);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 10000);

    // WebSocket for real-time updates
    let ws: WebSocket;
    try {
      ws = createWebSocket();
      ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.type === "notification") {
          setActivities((prev) => [data, ...prev].slice(0, 50));
        }
      };
    } catch {
      // WS not available
    }

    return () => {
      clearInterval(interval);
      ws?.close();
    };
  }, []);

  async function loadData() {
    try {
      const [statsRes, tasksRes, agentsRes] = await Promise.all([
        api.getStats(),
        api.getTasks({ limit: "20" }),
        api.getAgents(),
      ]);
      setStats(statsRes);
      setTasks(tasksRes.tasks);
      setAgents(agentsRes.agents);
    } catch {
      // API not available yet
    }
  }

  async function handleCreateTask(data: any) {
    await api.createTask(data);
    setShowCreateTask(false);
    loadData();
  }

  async function handleApprove(taskId: string, approved: boolean) {
    await api.approve(taskId, approved);
    loadData();
  }

  return (
    <div className="flex h-screen">
      <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />

      <main className="flex-1 overflow-auto p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold">
              {activeTab === "overview" && "Mission Control"}
              {activeTab === "tasks" && "Tasks"}
              {activeTab === "agents" && "Agent Pool"}
              {activeTab === "leads" && "Lead Generation"}
              {activeTab === "campaigns" && "Campaigns"}
            </h1>
            <p className="text-gray-400 text-sm mt-1">ATLAS Autonomous Agent System</p>
          </div>
          <button
            onClick={() => setShowCreateTask(true)}
            className="bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
          >
            + New Task
          </button>
        </div>

        {activeTab === "overview" && (
          <div className="space-y-6">
            <StatsCards stats={stats} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <TaskList
                tasks={tasks.filter((t) => t.status !== "completed").slice(0, 10)}
                title="Active Tasks"
                onApprove={handleApprove}
              />
              <ActivityFeed activities={activities} />
            </div>
            <AgentList agents={agents} />
          </div>
        )}

        {activeTab === "tasks" && (
          <TaskList tasks={tasks} title="All Tasks" onApprove={handleApprove} />
        )}

        {activeTab === "agents" && <AgentList agents={agents} />}

        {showCreateTask && (
          <CreateTaskModal onSubmit={handleCreateTask} onClose={() => setShowCreateTask(false)} />
        )}
      </main>
    </div>
  );
}
