export interface SelectedOption {
  groupId: string;
  optionId: string;
}

export interface OrderLineInput {
  mutationId: string;
  itemId: string;
  selectedOptions: SelectedOption[];
  quantity: number;
  expectedVersion: number | null;
}

export interface OrderLineView {
  id: string;
  participantId: string;
  itemId: string;
  selectedOptions: SelectedOption[];
  quantity: number;
  unitPriceTwd: number;
  version: number;
}
