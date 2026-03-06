"use client";

interface AgentListProps {
  agents: any[];
}

const statusColors: Record<string, string> = {
  idle: "text-gray-400",
  busy: "text-blue-400",
  error: "text-red-400",
  stopped: "text-gray-600",
};

export function AgentList({ agents }: AgentListProps) {
  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-800">
        <h3 className="font-semibold">Agent Pool</h3>
      </div>

      {agents.length === 0 ? (
        <div className="p-8 text-center text-gray-500">No active agents</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
          {agents.map((agent) => (
            <div key={agent.id} className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="flex items-center justify-between mb-3">
                <h4 className="font-medium text-sm">{agent.name}</h4>
                <span className={`text-xs font-medium ${statusColors[agent.status]}`}>
                  {agent.status.toUpperCase()}
                </span>
              </div>

              <div className="space-y-2 text-xs text-gray-400">
                <div className="flex justify-between">
                  <span>Tasks completed</span>
                  <span className="text-gray-200">{agent.stats.tasksCompleted}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tasks failed</span>
                  <span className="text-gray-200">{agent.stats.tasksFailed}</span>
                </div>
                <div className="flex justify-between">
                  <span>Total cost</span>
                  <span className="text-gray-200">${agent.stats.totalCostUsd.toFixed(4)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tokens used</span>
                  <span className="text-gray-200">{agent.stats.totalTokensUsed.toLocaleString()}</span>
                </div>
              </div>

              {agent.currentTaskId && (
                <div className="mt-3 pt-3 border-t border-gray-700">
                  <p className="text-xs text-blue-400">Working on: {agent.currentTaskId}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
