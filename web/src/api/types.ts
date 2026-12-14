export interface User {
  user_id: string;
  name: string;
}

export interface Exercise {
  exercise_id: string;
  user_id: string;
  name: string;
  muscles: string;
  unit: 'reps' | 'sec';
  per_side: boolean;
  video_url: string;
  active: boolean;
}

export interface ProgramItem {
  user_id: string;
  workout: string;
  order: number;
  exercise_id: string;
  plan_sets: number | null;
  plan_target: number | null;
  plan_text: string;
}

export interface Session {
  session_id: string;
  user_id: string;
  date: string;
  workout: string;
  notes: string;
  source: string;
  created_at: string;
}

export interface SessionExercise {
  session_id: string;
  exercise_id: string;
  order: number;
  plan_text: string;
  next_hint: string;
}

export interface SetRow {
  session_id: string;
  exercise_id: string;
  set_no: number;
  weight_kg: number;
  weight_note: string;
  value: number;
  done: boolean;
}

export interface BodyWeightRow {
  user_id: string;
  date: string;
  weight_kg: number;
  updated_at: string;
}

/** Рядок їжі: записує Claude Project у вкладку Food, апка лише показує. */
export interface FoodRow {
  entry_id: string;
  user_id: string;
  date: string;
  meal_id: string;
  meal: string;
  item: string;
  grams: number | null;
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  note: string;
  created_at: string;
}

export interface FoodTargets {
  kcal: number;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
}

/** Ціль діє з from_date ('' = з самого початку) до наступного рядка. */
export interface FoodTargetRow extends FoodTargets {
  user_id: string;
  from_date: string;
  updated_at: string;
}

export interface Bootstrap {
  user: User;
  exercises: Exercise[];
  program: ProgramItem[];
  sessions: Session[];
  sessionExercises: SessionExercise[];
  sets: SetRow[];
  bodyWeight: BodyWeightRow[];
  /** Необовʼязкові: у старих знімках з localStorage їх немає. */
  food?: FoodRow[];
  /** Історія цілей за from_date; у старих знімках тут міг бути один обʼєкт. */
  foodTargets?: FoodTargetRow[] | FoodTargetRow | null;
}
