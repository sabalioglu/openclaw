"use client";

interface ActivityFeedProps {
  activities: any[];
}

export function ActivityFeed({ activities }: ActivityFeedProps) {
  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-800">
        <h3 className="font-semibold">Live Activity</h3>
      </div>

      {activities.length === 0 ? (
        <div className="p-8 text-center text-gray-500">
          <p>Waiting for events...</p>
          <p className="text-xs mt-1">Real-time updates via WebSocket</p>
        </div>
      ) : (
        <div className="divide-y divide-gray-800 max-h-96 overflow-auto">
          {activities.map((activity, i) => (
            <div key={i} className="px-4 py-3">
              <div className="flex items-start gap-2">
                <span className="text-sm">
                  {activity.type === "error"
                    ? "❌"
                    : activity.type === "task_complete"
                      ? "✅"
                      : activity.type === "approval_request"
                        ? "⚠️"
                        : "ℹ️"}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{activity.title}</p>
                  <p className="text-xs text-gray-500 mt-0.5 whitespace-pre-wrap">{activity.message}</p>
                  <p className="text-xs text-gray-600 mt-1">
                    {new Date(activity.timestamp).toLocaleTimeString()}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
