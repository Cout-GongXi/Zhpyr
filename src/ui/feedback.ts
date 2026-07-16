export interface ConfirmUiOptions {
  title: string;
  content: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

export interface PromptUiOptions extends ConfirmUiOptions {
  label?: string;
  value?: string;
  placeholder?: string;
}

export interface ChoiceUiOption<T extends string = string> {
  value: T;
  label: string;
  type?: "default" | "primary" | "error";
}

export type UiMessageType = "success" | "info" | "warning" | "error";

export type UiFeedbackRequest =
  | ({ kind: "confirm" } & ConfirmUiOptions & { resolve(value: boolean): void })
  | ({ kind: "prompt" } & PromptUiOptions & { resolve(value: string | null): void })
  | {
      kind: "choice";
      title: string;
      content: string;
      options: readonly ChoiceUiOption[];
      resolve(value: string | null): void;
    }
  | { kind: "message"; type: UiMessageType; content: string };

type UiFeedbackConsumer = (request: UiFeedbackRequest) => void;
let consumer: UiFeedbackConsumer | null = null;

export function installUiFeedbackConsumer(next: UiFeedbackConsumer): () => void {
  consumer = next;
  return () => {
    if (consumer === next) consumer = null;
  };
}

function deliver(request: UiFeedbackRequest): void {
  if (!consumer) {
    if (request.kind === "confirm") request.resolve(false);
    else if (request.kind === "prompt" || request.kind === "choice") request.resolve(null);
    return;
  }
  consumer(request);
}

export function confirmUi(options: ConfirmUiOptions): Promise<boolean> {
  return new Promise((resolve) => deliver({ kind: "confirm", ...options, resolve }));
}

export function promptUi(options: PromptUiOptions): Promise<string | null> {
  return new Promise((resolve) => deliver({ kind: "prompt", ...options, resolve }));
}

export function chooseUi<T extends string>(
  title: string,
  content: string,
  options: readonly ChoiceUiOption<T>[],
): Promise<T | null> {
  return new Promise((resolve) =>
    deliver({
      kind: "choice",
      title,
      content,
      options,
      resolve: (value) => resolve(value as T | null),
    }),
  );
}

export function messageUi(type: UiMessageType, content: string): void {
  deliver({ kind: "message", type, content });
}
