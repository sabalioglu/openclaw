import { z } from "zod";

export const CreateTaskSchema = z.object({
  title: z.string().min(1),
  description: z.string(),
  priority: z.enum(["critical", "high", "medium", "low"]).default("medium"),
  agentType: z.enum(["coder", "browser", "marketing", "leadgen", "deploy", "research", "custom"]),
  input: z.record(z.unknown()).default({}),
  requiresApproval: z.boolean().default(false),
  parentTaskId: z.string().optional(),
  metadata: z.record(z.unknown()).default({}),
});

export const ApprovalSchema = z.object({
  taskId: z.string(),
  approved: z.boolean(),
  message: z.string().optional(),
});

export const BrowseRequestSchema = z.object({
  url: z.string().url(),
  screenshot: z.boolean().default(false),
  waitFor: z.string().optional(),
  extractSelector: z.string().optional(),
  actions: z
    .array(
      z.object({
        type: z.enum(["click", "fill", "wait", "scroll", "press"]),
        selector: z.string().optional(),
        value: z.string().optional(),
        ms: z.number().optional(),
        key: z.string().optional(),
      })
    )
    .optional(),
});

export const SendMessageSchema = z.object({
  channel: z.enum(["telegram", "whatsapp", "web", "all"]),
  message: z.string(),
  taskId: z.string().optional(),
});

export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;
export type ApprovalInput = z.infer<typeof ApprovalSchema>;
