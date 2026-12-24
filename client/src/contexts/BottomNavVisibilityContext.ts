import { createContext, type Dispatch, type SetStateAction } from "react";

export type BottomNavVisibilitySetter = Dispatch<SetStateAction<boolean>>;

export const BottomNavVisibilityContext =
  createContext<BottomNavVisibilitySetter | null>(null);
