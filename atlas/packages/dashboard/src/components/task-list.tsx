"use client";

interface TaskListProps {
  tasks: any[];
  title: string;
  onApprove: (taskId: string, approved: boolean) => void;
}

const statusColors: Record<string, string> = {
  pending: "bg-gray-500",
  queued: "bg-yellow-500",
  running: "bg-blue-500 animate-pulse",
  waiting_approval: "bg-orange-500 animate-pulse",
  completed: "bg-green-500",
  failed: "bg-red-500",
  cancelled: "bg-gray-600",
};

const agentIcons: Record<string, string> = {
  coder: "💻",
  browser: "🌐",
  marketing: "📢",
  leadgen: "🎯",
  deploy: "🚀",
  research: "🔍",
};

export function TaskList({ tasks, title, onApprove }: TaskListProps) {
  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-800">
        <h3 className="font-semibold">{title}</h3>
      </div>

      {tasks.length === 0 ? (
        <div className="p-8 text-center text-gray-500">No tasks yet</div>
      ) : (
        <div className="divide-y divide-gray-800">
          {tasks.map((task) => (
            <div key={task.id} className="px-4 py-3 hover:bg-gray-800/50 transition-colors">
              <div className="flex items-center gap-3">
                <span className="text-lg">{agentIcons[task.agent_type] || "📌"}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${statusColors[task.status] || "bg-gray-500"}`} />
                    <p className="text-sm font-medium truncate">{task.title}</p>
                  </div>
                  <p className="text-xs text-gray-500 truncate mt-0.5">{task.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500">{task.status}</span>
                  {task.status === "waiting_approval" && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => onApprove(task.id, true)}
                        className="px-2 py-1 bg-green-600 hover:bg-green-700 rounded text-xs"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => onApprove(task.id, false)}
                        className="px-2 py-1 bg-red-600 hover:bg-red-700 rounded text-xs"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
