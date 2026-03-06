"use client";

const tabs = [
  { id: "overview", label: "Overview", icon: "⚡" },
  { id: "tasks", label: "Tasks", icon: "📋" },
  { id: "agents", label: "Agents", icon: "🤖" },
  { id: "leads", label: "Leads", icon: "🎯" },
  { id: "campaigns", label: "Campaigns", icon: "📢" },
] as const;

interface SidebarProps {
  activeTab: string;
  onTabChange: (tab: any) => void;
}

export function Sidebar({ activeTab, onTabChange }: SidebarProps) {
  return (
    <aside className="w-64 bg-gray-900 border-r border-gray-800 p-4 flex flex-col">
      <div className="mb-8">
        <h2 className="text-xl font-bold text-blue-400">ATLAS</h2>
        <p className="text-xs text-gray-500">Mission Control v1.0</p>
      </div>

      <nav className="space-y-1 flex-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
              activeTab === tab.id
                ? "bg-blue-600/20 text-blue-400"
                : "text-gray-400 hover:text-gray-200 hover:bg-gray-800"
            }`}
          >
            <span>{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      <div className="mt-auto pt-4 border-t border-gray-800">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
          <span className="text-xs text-gray-500">System Online</span>
        </div>
      </div>
    </aside>
  );
}
