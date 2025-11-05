import React, { useState, useEffect, useReducer, useCallback, useRef } from 'react';
import { Coord, Direction, GameStatus, PowerUpType, ActivePowerUp } from './types';
import { GRID_SIZE, INITIAL_SPEED_MS, POWER_UPS, POWER_UP_DURATION_TICKS, BLINK_RATE_TICKS, MAX_SPEED_MS, MIN_SPEED_MS, SPEED_CHANGE_MS, NEON_COLORS, INITIAL_SNAKE_LENGTH } from './constants';
import { audioService } from './services/audioService';

// --- UTILITY FUNCTIONS ---
const getRandomCoord = (exclude: Coord[] = []): Coord => {
    let newCoord: Coord;
    do {
        newCoord = {
            x: Math.floor(Math.random() * GRID_SIZE),
            y: Math.floor(Math.random() * GRID_SIZE),
        };
    } while (exclude.some(c => c.x === newCoord.x && c.y === newCoord.y));
    return newCoord;
};

const getRandomItem = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

// --- GAME STATE & REDUCER ---

interface GameState {
    status: GameStatus;
    snake: Coord[];
    direction: Direction;
    nextDirection: Direction;
    food: Coord;
    remedyFood: Coord | null;
    bombs: Coord[];
    speed: number;
    score: number;
    highScore: number;
    activePowerUps: ActivePowerUp[];
    snakeColor: string;
    tick: number; // a counter for timed effects
}

type GameAction =
    | { type: 'START_GAME' }
    | { type: 'CHANGE_DIRECTION'; payload: Direction }
    | { type: 'GAME_TICK' }
    | { type: 'RESET' };

const createInitialState = (): GameState => {
    const startSnake: Coord[] = [];
    const startX = Math.floor(GRID_SIZE / 2);
    const startY = Math.floor(GRID_SIZE / 2);
    for(let i=0; i < INITIAL_SNAKE_LENGTH; i++) {
        startSnake.push({ x: startX - i, y: startY });
    }

    const food = getRandomCoord(startSnake);

    return {
        status: GameStatus.READY,
        snake: startSnake,
        direction: Direction.RIGHT,
        nextDirection: Direction.RIGHT,
        food,
        remedyFood: null,
        bombs: [getRandomCoord([...startSnake, food])],
        speed: INITIAL_SPEED_MS,
        score: 0,
        highScore: parseInt(localStorage.getItem('snakeHighScore') || '0', 10),
        activePowerUps: [],
        snakeColor: 'cyan',
        tick: 0,
    };
};

const gameReducer = (state: GameState, action: GameAction): GameState => {
    switch (action.type) {
        case 'START_GAME':
            if (state.status === GameStatus.PLAYING) return state;
            return { ...createInitialState(), status: GameStatus.PLAYING, highScore: state.highScore };

        case 'CHANGE_DIRECTION': {
            if (state.status !== GameStatus.PLAYING) return state;
            
            const { direction } = state;
            const isControlsReversed = state.activePowerUps.some(p => p.type === PowerUpType.REVERSE_CONTROLS);

            let newDirection = action.payload;

            if (isControlsReversed) {
                if (newDirection === Direction.UP) newDirection = Direction.DOWN;
                else if (newDirection === Direction.DOWN) newDirection = Direction.UP;
                else if (newDirection === Direction.LEFT) newDirection = Direction.RIGHT;
                else if (newDirection === Direction.RIGHT) newDirection = Direction.LEFT;
            }

            const isOpposite = (
                (newDirection === Direction.UP && direction === Direction.DOWN) ||
                (newDirection === Direction.DOWN && direction === Direction.UP) ||
                (newDirection === Direction.LEFT && direction === Direction.RIGHT) ||
                (newDirection === Direction.RIGHT && direction === Direction.LEFT)
            );

            if (!isOpposite) {
                return { ...state, nextDirection: newDirection };
            }
            return state;
        }

        case 'GAME_TICK': {
            if (state.status !== GameStatus.PLAYING) return state;

            let { snake, food, remedyFood, bombs, score, snakeColor, tick } = { ...state };
            let direction = state.nextDirection;

            // --- DERIVE STATE FROM POWER-UPS ---
            const activeTypes = new Set(state.activePowerUps.map(p => p.type));
            const isBlinking = activeTypes.has(PowerUpType.BLINK);
            const canCrossWalls = activeTypes.has(PowerUpType.WALL_PASS);
            const pointMultiplier = activeTypes.has(PowerUpType.DOUBLE_POINTS) ? 2 : 1;

            let speed = INITIAL_SPEED_MS;
            state.activePowerUps.forEach(p => {
                if (p.type === PowerUpType.SPEED_UP) speed = Math.max(MAX_SPEED_MS, speed - SPEED_CHANGE_MS);
                if (p.type === PowerUpType.SPEED_DOWN) speed = Math.min(MIN_SPEED_MS, speed + SPEED_CHANGE_MS);
            });

            // --- UPDATE POWER-UPS DURATION ---
            let activePowerUps = state.activePowerUps
                .map(p => ({ ...p, duration: p.duration - 1 }))
                .filter(p => p.duration > 0);
             
            const newHead = { ...snake[0] };
            switch (direction) {
                case Direction.UP: newHead.y -= 1; break;
                case Direction.DOWN: newHead.y += 1; break;
                case Direction.LEFT: newHead.x -= 1; break;
                case Direction.RIGHT: newHead.x += 1; break;
            }
            
            // --- HANDLE COLLISIONS ---
            // Wall collision
            if (canCrossWalls) {
                if (newHead.x < 0) newHead.x = GRID_SIZE - 1;
                if (newHead.x >= GRID_SIZE) newHead.x = 0;
                if (newHead.y < 0) newHead.y = GRID_SIZE - 1;
                if (newHead.y >= GRID_SIZE) newHead.y = 0;
            } else if (newHead.x < 0 || newHead.x >= GRID_SIZE || newHead.y < 0 || newHead.y >= GRID_SIZE) {
                audioService.playGameOverSound();
                const newHighScore = Math.max(state.highScore, score);
                localStorage.setItem('snakeHighScore', String(newHighScore));
                return { ...state, status: GameStatus.GAME_OVER, highScore: newHighScore };
            }

            // Self collision & Bomb collision
            const isGameOver = snake.some(s => s.x === newHead.x && s.y === newHead.y) || 
                               bombs.some(b => b.x === newHead.x && b.y === newHead.y);

            if (isGameOver) {
                 if (bombs.some(b => b.x === newHead.x && b.y === newHead.y)) audioService.playBombSound();
                 else audioService.playGameOverSound();
                 const newHighScore = Math.max(state.highScore, score);
                 localStorage.setItem('snakeHighScore', String(newHighScore));
                 return { ...state, status: GameStatus.GAME_OVER, highScore: newHighScore };
            }
            
            const newSnake = [newHead, ...snake];
            let newBombs = [...bombs];
            let eaten = false;

            // Remedy food collision
            if (remedyFood && newHead.x === remedyFood.x && newHead.y === remedyFood.y) {
                score += 25;
                audioService.playCleanseSound();
                remedyFood = null;
                eaten = true;
                // Remove negative effects
                activePowerUps = activePowerUps.filter(p => ![PowerUpType.BLINK, PowerUpType.REVERSE_CONTROLS, PowerUpType.SPEED_DOWN].includes(p.type));
            }

            // Normal food collision
            if (newHead.x === food.x && newHead.y === food.y) {
                score += (10 * pointMultiplier);
                audioService.playEatSound();
                eaten = true;
                
                const allObjects = [...newSnake, ...newBombs, remedyFood].filter(Boolean) as Coord[];
                food = getRandomCoord(allObjects);

                // Add a new bomb every 50 points
                if (score > 0 && score % 50 === 0 && newBombs.length < 10) {
                     newBombs.push(getRandomCoord([...allObjects, food]));
                }
                
                // Activate a random power-up
                audioService.playPowerUpSound();
                const newPowerUpType = getRandomItem(POWER_UPS);
                const newPowerUp: ActivePowerUp = { id: Date.now(), type: newPowerUpType, duration: POWER_UP_DURATION_TICKS };

                // Handle power-up logic
                if (newPowerUpType === PowerUpType.SPEED_UP) {
                    const slowIndex = activePowerUps.findIndex(p => p.type === PowerUpType.SPEED_DOWN);
                    if (slowIndex > -1) activePowerUps.splice(slowIndex, 1);
                    else activePowerUps.push(newPowerUp);
                } else if (newPowerUpType === PowerUpType.SPEED_DOWN) {
                    const fastIndex = activePowerUps.findIndex(p => p.type === PowerUpType.SPEED_UP);
                    if (fastIndex > -1) activePowerUps.splice(fastIndex, 1);
                    else activePowerUps.push(newPowerUp);
                } else if (newPowerUpType === PowerUpType.CUT_IN_HALF) {
                    const halfLength = Math.max(2, Math.ceil(newSnake.length / 2));
                    while (newSnake.length > halfLength) newSnake.pop();
                    // Add a short-lived indicator to the stack
                    activePowerUps.push({ ...newPowerUp, duration: 80 }); 
                } else {
                    // For non-stacking powers, remove existing one before adding new, refreshing duration
                    activePowerUps = activePowerUps.filter(p => p.type !== newPowerUpType);
                    activePowerUps.push(newPowerUp);
                }
                
                snakeColor = getRandomItem(NEON_COLORS);

                // Chance to spawn remedy food if a negative effect is active
                const hasBadEffect = activePowerUps.some(p => [PowerUpType.BLINK, PowerUpType.REVERSE_CONTROLS, PowerUpType.SPEED_DOWN].includes(p.type));
                if (!remedyFood && hasBadEffect && Math.random() < 0.33) {
                    remedyFood = getRandomCoord([...allObjects, food]);
                }

            } 
            
            if (!eaten) {
                newSnake.pop();
            }

            return {
                ...state,
                snake: newSnake,
                food,
                remedyFood,
                bombs: newBombs,
                direction,
                speed,
                score,
                activePowerUps,
                snakeColor,
                tick: tick + 1,
            };
        }
        
        case 'RESET':
          return createInitialState();

        default:
            return state;
    }
};


// --- CUSTOM HOOKS ---
const useInterval = (callback: () => void, delay: number | null) => {
    const savedCallback = useRef<() => void>();

    useEffect(() => {
        savedCallback.current = callback;
    }, [callback]);

    useEffect(() => {
        const tick = () => {
            if (savedCallback.current) {
                savedCallback.current();
            }
        };
        if (delay !== null) {
            const id = setInterval(tick, delay);
            return () => clearInterval(id);
        }
    }, [delay]);
};


// --- UI COMPONENTS ---
interface GameBoardProps {
    state: GameState;
}

const GameBoard: React.FC<GameBoardProps> = ({ state }) => {
    const { snake, food, remedyFood, bombs, snakeColor, tick, status, activePowerUps } = state;
    const isBlinking = activePowerUps.some(p => p.type === PowerUpType.BLINK);

    const renderCellContent = (x: number, y: number): React.ReactNode => {
        const isHead = snake[0].x === x && snake[0].y === y;
        const isBody = snake.slice(1).some(segment => segment.x === x && segment.y === y);
        const isFood = food.x === x && food.y === y;
        const isRemedyFood = remedyFood && remedyFood.x === x && remedyFood.y === y;
        const isBomb = bombs.some(bomb => bomb.x === x && bomb.y === y);
        
        if (isBlinking && status === GameStatus.PLAYING) {
            if (tick % BLINK_RATE_TICKS < BLINK_RATE_TICKS / 2) {
                if (isHead || isBody) return null;
            }
        }

        if (isHead) return <div className={`w-full h-full bg-${snakeColor}-400 shadow-[0_0_8px_theme(colors.${snakeColor}.400)] rounded-sm`}></div>;
        if (isBody) return <div className={`w-full h-full bg-${snakeColor}-600 shadow-[0_0_6px_theme(colors.${snakeColor}.600)] rounded-sm`}></div>;
        if (isFood) return <div className="w-full h-full bg-fuchsia-500 shadow-[0_0_12px_theme(colors.fuchsia.500)] rounded-full animate-pulse"></div>;
        if (isRemedyFood) return <div className="w-full h-full bg-sky-400 shadow-[0_0_12px_theme(colors.sky.400)] rounded-md animate-pulse"></div>;
        if (isBomb) return <div className="w-full h-full bg-red-500 shadow-[0_0_12px_theme(colors.red.500)] rounded-full animate-pulse"></div>;
        return null;
    };

    return (
        <div 
            className="grid border-2 bg-black bg-opacity-40 aspect-square w-full"
            style={{ 
                gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)`,
                gridTemplateRows: `repeat(${GRID_SIZE}, 1fr)`,
                borderColor: `var(--neon-${state.snakeColor})`,
                boxShadow: `0 0 20px var(--neon-${state.snakeColor}), inset 0 0 10px color-mix(in srgb, var(--neon-${state.snakeColor}) 40%, black)`,
            }}
        >
            {Array.from({ length: GRID_SIZE * GRID_SIZE }).map((_, i) => (
                <div key={i} className="aspect-square">
                    {renderCellContent(i % GRID_SIZE, Math.floor(i / GRID_SIZE))}
                </div>
            ))}
        </div>
    );
};

const EffectStack: React.FC<{ powerUps: ActivePowerUp[] }> = ({ powerUps }) => {
    const getEffectName = (type: PowerUpType) => {
      switch(type) {
        case PowerUpType.SPEED_UP: return '+1 SPEED';
        case PowerUpType.SPEED_DOWN: return '-1 SPEED';
        case PowerUpType.WALL_PASS: return 'GHOST';
        case PowerUpType.BLINK: return 'BLINK';
        case PowerUpType.REVERSE_CONTROLS: return 'CONFUSE';
        case PowerUpType.DOUBLE_POINTS: return '2x SCORE';
        case PowerUpType.CUT_IN_HALF: return 'SHRUNK!';
        default: return type;
      }
    }
    const isBad = (type: PowerUpType) => [PowerUpType.SPEED_DOWN, PowerUpType.REVERSE_CONTROLS, PowerUpType.BLINK].includes(type);

    return (
      <div className="w-full md:w-48 md:ml-4 text-center mt-4 md:mt-0">
        <h3 className="text-lg text-yellow-400 [text-shadow:0_0_5px_theme(colors.yellow.400)] mb-2">EFFECTS</h3>
        <div className="h-80 md:h-full p-2 border-2 border-gray-700 bg-black bg-opacity-40 flex flex-col items-center overflow-y-auto">
            {powerUps.length === 0 && <p className="text-gray-500 mt-4">None</p>}
            {powerUps.map(p => (
                <div key={p.id} className={`my-1 px-2 py-1 rounded w-full text-sm ${isBad(p.type) ? 'bg-red-900 text-red-300' : 'bg-green-900 text-lime-300'}`}>
                   {getEffectName(p.type)}
                </div>
            ))}
        </div>
      </div>
    );
};


const GameOverOverlay: React.FC<{ score: number; onRestart: () => void; }> = ({ score, onRestart }) => (
    <div className="absolute inset-0 bg-black bg-opacity-70 flex flex-col items-center justify-center text-center backdrop-blur-sm">
        <h2 className="text-5xl text-red-500 [text-shadow:0_0_10px_theme(colors.red.500)] mb-4">GAME OVER</h2>
        <p className="text-2xl text-white [text-shadow:0_0_5px_theme(colors.white)] mb-8">Final Score: {score}</p>
        <button onClick={onRestart} className="px-6 py-3 bg-cyan-500 text-black font-bold rounded-lg border-2 border-cyan-300 shadow-[0_0_15px_theme(colors.cyan.400)] hover:bg-cyan-400 hover:shadow-[0_0_20px_theme(colors.cyan.300)] transition-all">RESTART</button>
    </div>
);

const StartOverlay: React.FC<{ onStart: () => void; }> = ({ onStart }) => (
    <div className="absolute inset-0 bg-black bg-opacity-70 flex flex-col items-center justify-center text-center backdrop-blur-sm">
        <h2 className="text-4xl sm:text-5xl text-cyan-400 [text-shadow:0_0_10px_theme(colors.cyan.400)] mb-6">CHAOTIC NEON SNAKE</h2>
        <p className="text-lg text-white [text-shadow:0_0_5px_theme(colors.white)] mb-8">Use arrow keys or swipe to move</p>
        <button onClick={onStart} className="px-8 py-4 bg-lime-500 text-black font-bold rounded-lg border-2 border-lime-300 shadow-[0_0_15px_theme(colors.lime.400)] hover:bg-lime-400 hover:shadow-[0_0_20px_theme(colors.lime.300)] transition-all text-2xl animate-pulse">START</button>
    </div>
);


// --- MAIN APP COMPONENT ---
const App: React.FC = () => {
    const [state, dispatch] = useReducer(gameReducer, undefined, createInitialState);
    const touchStartRef = useRef<{ x: number, y: number } | null>(null);
    const MIN_SWIPE_DISTANCE = 40;

    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        let direction: Direction | null = null;
        switch (e.key) {
            case 'ArrowUp': case 'w': direction = Direction.UP; break;
            case 'ArrowDown': case 's': direction = Direction.DOWN; break;
            case 'ArrowLeft': case 'a': direction = Direction.LEFT; break;
            case 'ArrowRight': case 'd': direction = Direction.RIGHT; break;
            case ' ': e.preventDefault();
                if(state.status === GameStatus.READY || state.status === GameStatus.GAME_OVER) dispatch({ type: 'START_GAME' });
                return;
            default: return;
        }
        e.preventDefault();
        if (direction !== null) {
            dispatch({ type: 'CHANGE_DIRECTION', payload: direction });
        }
    }, [state.status]);

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleKeyDown]);
    
    useInterval(
        () => dispatch({ type: 'GAME_TICK' }),
        state.status === GameStatus.PLAYING ? state.speed : null
    );
    
    const handleTouchStart = (e: React.TouchEvent) => {
        if (e.touches.length === 1) {
            touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }
    };

    const handleTouchEnd = (e: React.TouchEvent) => {
        if (!touchStartRef.current || e.changedTouches.length === 0) {
            return;
        }

        const touchEnd = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
        const touchStart = touchStartRef.current;
        touchStartRef.current = null; // Reset after use

        const deltaX = touchEnd.x - touchStart.x;
        const deltaY = touchEnd.y - touchStart.y;
        
        if (Math.abs(deltaX) < MIN_SWIPE_DISTANCE && Math.abs(deltaY) < MIN_SWIPE_DISTANCE) {
            if (state.status === GameStatus.READY || state.status === GameStatus.GAME_OVER) {
                dispatch({ type: 'START_GAME' });
            }
            return;
        }

        let direction: Direction | null = null;
        if (Math.abs(deltaX) > Math.abs(deltaY)) { // Horizontal swipe
            direction = deltaX > 0 ? Direction.RIGHT : Direction.LEFT;
        } else { // Vertical swipe
            direction = deltaY > 0 ? Direction.DOWN : Direction.UP;
        }
        
        if (direction !== null) {
            dispatch({ type: 'CHANGE_DIRECTION', payload: direction });
        }
    };

    const handleTouchMove = (e: React.TouchEvent) => {
        e.preventDefault();
    };


    const neonColorVars = NEON_COLORS.reduce((acc, color) => ({
      ...acc,
      [`--neon-${color}`]: `theme(colors.${color}.500)`
    }), {});


    return (
        <div className="min-h-screen bg-black flex flex-col items-center justify-center p-4 text-white" style={neonColorVars as React.CSSProperties}>
            <header className="w-full max-w-6xl text-center mb-4">
                <h1 className={`text-3xl md:text-4xl [text-shadow:0_0_10px_theme(colors.${state.snakeColor}.500)] text-${state.snakeColor}-500 transition-colors duration-500`}>
                  Chaotic Neon Snake
                </h1>
            </header>
            
            <main className="w-full max-w-6xl mx-auto flex flex-col md:flex-row justify-center">
                <div className="w-full max-w-2xl">
                    <div className="flex justify-between items-center text-lg md:text-xl mb-2 px-2">
                        <div className={`text-${state.snakeColor}-400 [text-shadow:0_0_5px_theme(colors.${state.snakeColor}.400)]`}>SCORE: {state.score}</div>
                        <div className="text-yellow-400 [text-shadow:0_0_5px_theme(colors.yellow.400)]">HIGH: {state.highScore}</div>
                    </div>
                    <div 
                        className="relative"
                        onTouchStart={handleTouchStart}
                        onTouchEnd={handleTouchEnd}
                        onTouchMove={handleTouchMove}
                    >
                        <GameBoard state={state} />
                        {state.status === GameStatus.READY && <StartOverlay onStart={() => dispatch({ type: 'START_GAME' })} />}
                        {state.status === GameStatus.GAME_OVER && <GameOverOverlay score={state.score} onRestart={() => dispatch({ type: 'START_GAME' })} />}
                    </div>
                </div>
                <EffectStack powerUps={state.activePowerUps} />
            </main>

             <footer className="text-gray-600 text-xs mt-4 text-center">
                Use Arrow Keys, WASD, or Swipe to move. Space to start/restart.
            </footer>
        </div>
    );
};

export default App;