import { PowerUpType } from './types';

export const GRID_SIZE = 25;
export const INITIAL_SPEED_MS = 150;
export const MAX_SPEED_MS = 50;
export const MIN_SPEED_MS = 300;
export const SPEED_CHANGE_MS = 25;
export const INITIAL_SNAKE_LENGTH = 3;

export const POWER_UP_DURATION_TICKS = 200; // about 30 seconds at initial speed
export const BLINK_RATE_TICKS = 6;

export const BOMB_LIFESPAN_SECONDS = 20;
export const BOMB_SPAWN_INTERVAL_SECONDS = 30;

// Convert seconds to ticks based on the initial game speed
export const BOMB_LIFESPAN_TICKS = Math.round((BOMB_LIFESPAN_SECONDS * 1000) / INITIAL_SPEED_MS);
export const BOMB_SPAWN_INTERVAL_TICKS = Math.round((BOMB_SPAWN_INTERVAL_SECONDS * 1000) / INITIAL_SPEED_MS);


export const POWER_UPS: PowerUpType[] = [
  PowerUpType.SPEED_UP,
  PowerUpType.SPEED_DOWN,
  PowerUpType.REVERSE_CONTROLS,
  PowerUpType.WALL_PASS,
  PowerUpType.CUT_IN_HALF,
  PowerUpType.BLINK,
  PowerUpType.DOUBLE_POINTS,
];

export const NEON_COLORS = [
    'cyan', 'fuchsia', 'lime', 'yellow', 'orange'
];
