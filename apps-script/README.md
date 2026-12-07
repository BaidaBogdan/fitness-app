# Бекенд: Google Sheet + Apps Script

## Розгортання (один раз, ~5 хв)

1. **Створи нову таблицю**: [sheets.new](https://sheets.new) → назви, наприклад, `FitnessApp DB`.
2. **Розширення → Apps Script**. У редакторі:
   - перейменуй `Code.gs` і встав вміст [Code.gs](Code.gs);
   - `+` → Скрипт → `Db` → встав [Db.gs](Db.gs);
   - `+` → Скрипт → `Legacy` → встав [Legacy.gs](Legacy.gs);
   - `+` → Скрипт → `Push` → встав [Push.gs](Push.gs);
   - `+` → Скрипт → `WebPush` → встав [WebPush.gs](WebPush.gs) (згенерований файл, шифрування пушів — не редагуй);
   - ⚙️ Налаштування проєкту → часовий пояс `Europe/Kyiv`.
3. **Запусти `setup`** (обери функцію зверху → ▶ Виконати), дай доступ до таблиць.
   У журналі буде `API_TOKEN: …` — збережи його, це пароль для апки.
   Створяться вкладки `Users, Exercises, Program, Sessions, SessionExercises, Sets, BodyWeight, PushSubs`,
   ключі для пушів і тригер `pushTick` (раз на 5 хв — розсилає нагадування про зважування).
4. У вкладці **Users** зміни імена `Юзер 1` / `Юзер 2` на справжні (`user_id` не чіпай). Історія імпортується юзеру **u1**.
5. ⚙️ Налаштування проєкту → Властивості скрипта → додай `LEGACY_SPREADSHEET_ID` = ID старої таблиці (частина URL між `/d/` і `/edit`).
   **Запусти `importLegacy`**: перенесе всі вкладки-дати зі старої таблиці (стара не змінюється).
   У журналі буде звіт: к-сть сесій / підходів / вправ і `totalsMismatch` (має бути `[]`).
   Повторний запуск безпечний — дублікатів не буде.
6. **Розгорнути → Нове розгортання** → тип «Вебзастосунок»:
   - Виконувати як: **Я**
   - Доступ: **Усі** (захист — токен)
   - Скопіюй URL `https://script.google.com/macros/s/…/exec` — він знадобиться апці.

Після змін у коді: Розгорнути → Керувати розгортаннями → ✏️ → Версія «Нова» (URL лишається той самий).

## Оновлення: пуш-нагадування про зважування

1. Додай файли `Push` і `WebPush` (див. крок 2), онови `Code.gs` і `Db.gs`.
2. Якщо в налаштуваннях проєкту увімкнено «Показувати файл маніфесту appsscript.json» — онови його з [appsscript.json](appsscript.json) (нові дозволи: зовнішні запити і тригери).
3. **Запусти `setup`** ще раз і дай нові дозволи (надсилати запити, керувати тригерами). Дані не зміняться.
4. Розгорнути → Керувати розгортаннями → ✏️ → Версія «Нова».
5. На айфоні: апка з початкового екрана → аватар → Налаштування → «Нагадування про зважування» → увімкни → «Надіслати тестове».

Нагадування приходить у вказаний час (±5 хв, за часовим поясом скрипта), лише якщо вагу за сьогодні ще не внесено.
Якщо тригер не спрацював понад 3 години — того дня нагадування вже не прийде.

## Оновлення: редактор програми

Онови `Code.gs` (перевірка довжини назви шаблону) і розгорни нову версію. Нових дозволів і вкладок немає.

## API

`POST <exec URL>`, `Content-Type: text/plain`, тіло — JSON `{ "token", "action", ...params }`.
Відповідь `{ ok: true, data }` або `{ ok: false, error }`.

| action | params | що робить |
|---|---|---|
| `users` | — | список юзерів |
| `bootstrap` | `user_id` | усі дані юзера: вправи, програма, тренування, підходи, вага |
| `saveSession` | `user_id, session{session_id,date,workout,notes}, exercises[{exercise_id,order,plan_text,next_hint,sets[{set_no,weight_kg,weight_note,value,done}]}]` | створює/замінює тренування (id генерує клієнт → безпечні повтори з офлайн-черги) |
| `deleteSession` | `user_id, session_id` | видаляє тренування |
| `upsertWeight` | `user_id, date, weight_kg` | вага за день (одна на дату) |
| `deleteWeight` | `user_id, date` | |
| `upsertExercise` | `user_id, exercise{exercise_id?,name,muscles,unit,per_side,video_url,active}` | створює/оновлює вправу |
| `saveProgram` | `user_id, workout, items[{exercise_id,plan_sets,plan_target,plan_text}]` | замінює склад шаблону (А/Б/…) |
| `pushKey` | — | публічний VAPID-ключ |
| `subscribePush` | `user_id, subscription{endpoint,keys{p256dh,auth}}, remind_time?` (`08:30`), `app_url?` | підписка пристрою на нагадування |
| `unsubscribePush` | `user_id, endpoint` | відписка |
| `testPush` | `user_id, endpoint` | надіслати тестове нагадування зараз |

Швидка перевірка з терміналу:
```bash
curl -sL -H 'Content-Type: text/plain' -d '{"token":"<TOKEN>","action":"users"}' '<EXEC_URL>'
```

## Тести (локально, без Google)

```bash
npm test
```
Мок Apps Script у `test/gas-mock.js`; `test/fixtures/legacy-tabs.json` — знімок старої таблиці.
Тести пушів розшифровують повідомлення і перевіряють підпис VAPID незалежно, засобами Node crypto.

`WebPush.gs` збирається з `push/webpush.js` (бібліотеки noble): `npm install && npm run build:push`.
