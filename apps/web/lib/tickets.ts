export const ticketStatuses = ["open", "assigned", "investigating", "in_progress", "waiting_on_user", "resolved", "closed"] as const;
export const ticketTypes = ["bug", "feature_request", "question"] as const;
export const ticketPriorities = ["low", "medium", "high", "urgent"] as const;

export type TicketStatus = (typeof ticketStatuses)[number];
export type TicketType = (typeof ticketTypes)[number];
export type TicketPriority = (typeof ticketPriorities)[number];

export type Ticket = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  body?: string;
  type: TicketType;
  priority: TicketPriority;
  status: TicketStatus;
  authorId: string;
  authorName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  featureId: string | null;
  featureTitle: string | null;
  featureNumber: number | null;
  number: number;
  createdAt: string;
  updatedAt: string;
};

export type TicketMessage = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  internal?: boolean;
  createdAt: string;
};

export type TicketEvent = {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
};

export function ticketCode(number: number) {
  return `#${number}`;
}

export function featureCode(number: number) {
  return `F-${number}`;
}

export type TicketFile = {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt: string;
};

export const ticketStatusLabel: Record<TicketStatus, string> = {
  open: "Open",
  assigned: "Assigned",
  investigating: "Investigating",
  in_progress: "In progress",
  waiting_on_user: "Waiting on user",
  resolved: "Resolved",
  closed: "Closed",
};

export const ticketTypeLabel: Record<TicketType, string> = {
  bug: "Bug",
  feature_request: "Feature request",
  question: "Question",
};

export const ticketPriorityLabel: Record<TicketPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

const order: TicketStatus[] = [...ticketStatuses];

export function staffMoves(from: TicketStatus): TicketStatus[] {
  return ticketStatuses.filter((to) => {
    if (from === to) return false;
    if (to === "closed") return true;
    if (from === "closed") return to === "open";
    if (from === "resolved" && to === "open") return true;
    if (from === "in_progress" && to === "resolved") return true;
    return Math.abs(order.indexOf(from) - order.indexOf(to)) === 1;
  });
}

export function clientMoves(from: TicketStatus): TicketStatus[] {
  const moves: TicketStatus[] = [];
  if (from !== "closed") moves.push("closed");
  if (from === "resolved") moves.push("open");
  return moves;
}
