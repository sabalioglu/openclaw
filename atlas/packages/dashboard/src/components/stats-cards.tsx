"use client";

interface StatsCardsProps {
  stats: any;
}

export function StatsCards({ stats }: StatsCardsProps) {
  const cards = [
    {
      label: "Total Tasks",
      value: stats?.tasks?.total || "0",
      sub: `${stats?.tasks?.running || 0} running`,
      color: "blue",
    },
    {
      label: "Completed",
      value: stats?.tasks?.completed || "0",
      sub: `${stats?.tasks?.failed || 0} failed`,
      color: "green",
    },
    {
      label: "Queue",
      value: stats?.queue?.waiting || "0",
      sub: `${stats?.queue?.active || 0} active`,
      color: "yellow",
    },
    {
      label: "Agents",
      value: stats?.agents || "0",
      sub: "active",
      color: "purple",
    },
    {
      label: "Leads",
      value: stats?.leads?.total || "0",
      sub: `avg score: ${Number(stats?.leads?.avg_score || 0).toFixed(0)}`,
      color: "pink",
    },
  ];

  const colorMap: Record<string, string> = {
    blue: "bg-blue-500/10 border-blue-500/30 text-blue-400",
    green: "bg-green-500/10 border-green-500/30 text-green-400",
    yellow: "bg-yellow-500/10 border-yellow-500/30 text-yellow-400",
    purple: "bg-purple-500/10 border-purple-500/30 text-purple-400",
    pink: "bg-pink-500/10 border-pink-500/30 text-pink-400",
  };

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
      {cards.map((card) => (
        <div key={card.label} className={`rounded-xl border p-4 ${colorMap[card.color]}`}>
          <p className="text-xs text-gray-400 mb-1">{card.label}</p>
          <p className="text-2xl font-bold">{card.value}</p>
          <p className="text-xs text-gray-500 mt-1">{card.sub}</p>
        </div>
      ))}
    </div>
  );
}
