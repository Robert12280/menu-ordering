import type { RoomStatus } from "../../rooms/domain/room";

export interface MenuOption {
  id: string;
  name: string;
  priceDeltaTwd: number;
  position: number;
}

export interface MenuOptionGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  position: number;
  options: MenuOption[];
}

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  basePriceTwd: number;
  position: number;
  optionGroups: MenuOptionGroup[];
}

export interface MenuCategory {
  id: string;
  name: string;
  position: number;
  items: MenuItem[];
}

export interface MenuSnapshot {
  schemaVersion: 1;
  roomId: string;
  version: number;
  status: RoomStatus;
  categories: MenuCategory[];
}
