import { promptUi } from "./feedback";

export interface InputDialogRequest {
  title: string;
  label: string;
  value?: string;
  confirmText?: string;
}

export function requestAppInput(request: InputDialogRequest): Promise<string | null> {
  return promptUi({
    title: request.title,
    content: request.label,
    label: request.label,
    value: request.value,
    confirmText: request.confirmText,
  });
}
