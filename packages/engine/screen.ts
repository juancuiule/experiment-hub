import { ScreenComponent } from './components';

// How long a screen must be on display before a submit advances. An early
// submit keeps the participant on the screen and shows `message` (or the
// built-in `validation.minDuration`). Supports [[key]] and {{ }} like other
// participant text.
export type MinDuration = {
  ms: number;
  message?: string;
};

export type FrameworkScreen = {
  slug: string;
  components: ScreenComponent[];
  minDuration?: MinDuration;
};
