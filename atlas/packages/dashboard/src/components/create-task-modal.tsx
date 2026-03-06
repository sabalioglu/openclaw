"use client";

import { useState } from "react";

interface CreateTaskModalProps {
  onSubmit: (data: any) => void;
  onClose: () => void;
}

const agentTypes = [
  { value: "coder", label: "Coder Agent", icon: "💻", desc: "Write code, edit files, create PRs" },
  { value: "browser", label: "Browser Agent", icon: "🌐", desc: "Web scraping, form filling, monitoring" },
  { value: "marketing", label: "Marketing Agent", icon: "📢", desc: "Content, campaigns, email sequences" },
  { value: "leadgen", label: "Lead Gen Agent", icon: "🎯", desc: "Find, enrich, and score leads" },
  { value: "deploy", label: "Deploy Agent", icon: "🚀", desc: "Build and deploy applications" },
  { value: "research", label: "Research Agent", icon: "🔍", desc: "Web research and analysis" },
];

export function CreateTaskModal({ onSubmit, onClose }: CreateTaskModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [agentType, setAgentType] = useState("coder");
  const [priority, setPriority] = useState("medium");
  const [requiresApproval, setRequiresApproval] = useState(false);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({ title, description, agentType, priority, requiresApproval, input: {} });
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div
        className="bg-gray-900 rounded-xl border border-gray-700 w-full max-w-lg p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-bold mb-4">Create New Task</h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-gray-400 mb-1">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              placeholder="What needs to be done?"
              required
            />
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none"
              placeholder="Detailed description..."
              required
            />
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-2">Agent Type</label>
            <div className="grid grid-cols-2 gap-2">
              {agentTypes.map((at) => (
                <button
                  key={at.value}
                  type="button"
                  onClick={() => setAgentType(at.value)}
                  className={`flex items-center gap-2 p-2 rounded-lg border text-left text-sm transition-colors ${
                    agentType === at.value
                      ? "border-blue-500 bg-blue-500/10"
                      : "border-gray-700 hover:border-gray-600"
                  }`}
                >
                  <span>{at.icon}</span>
                  <div>
                    <p className="font-medium text-xs">{at.label}</p>
                    <p className="text-xs text-gray-500">{at.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-4">
            <div className="flex-1">
              <label className="block text-sm text-gray-400 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm"
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={requiresApproval}
                  onChange={(e) => setRequiresApproval(e.target.checked)}
                  className="rounded"
                />
                Require approval
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm text-gray-400 hover:text-gray-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg text-sm font-medium"
            >
              Create Task
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
