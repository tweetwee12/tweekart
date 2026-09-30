// Ticket topics, shared by the client form and the server (migration 094).
export const TICKET_TOPICS = [
  { id: "delivery", label: "Delivery or tracking" },
  { id: "damaged", label: "Damaged, wrong or missing item" },
  { id: "return_refund", label: "Return or refund" },
  { id: "payment", label: "Payment" },
  { id: "cancel", label: "Cancelling an order" },
  { id: "product", label: "Question about a product" },
  { id: "account", label: "My account" },
  { id: "other", label: "Something else" }
] as const;

export type TicketTopic = (typeof TICKET_TOPICS)[number]["id"];

export const TICKET_TOPIC_LABEL: Record<string, string> = Object.fromEntries(TICKET_TOPICS.map(t => [t.id, t.label]));

export type TicketStatus = "open" | "awaiting_customer" | "resolved" | "closed";
