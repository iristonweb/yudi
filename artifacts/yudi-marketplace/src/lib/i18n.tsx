import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/**
 * Lightweight RU/EN i18n. Russian text is the source of truth and stays
 * inline in the components; `t(russianString)` returns the English mapping
 * when the active language is EN, or falls back to the original Russian
 * string for anything not yet translated (graceful degradation).
 * Placeholders use {name} tokens: t("Страница {n}", { n: 2 }).
 */

export type Lang = "ru" | "en";

const LANG_STORAGE_KEY = "yudi_lang";

const EN_DICT: Record<string, string> = {
  // ── Layout: sidebar ────────────────────────────────────────────────
  "Установить приложение": "Install app",
  "Ctrl + B — свернуть панель": "Ctrl + B — collapse panel",
  "Инвентарь": "Inventory",

  // ── Hero / landing ─────────────────────────────────────────────────
  "Торгуй": "Trade",
  "быстрее.": "faster.",
  "точнее.": "precise.",
  "выгоднее.": "profitable.",
  "CS2-маркетплейс с двумя путями исполнения — BOT и P2P. Синхронизируй инвентарь Steam и выставляй свои скины за минуты.":
    "CS2 marketplace with two execution lanes — BOT and P2P. Sync your Steam inventory and list your skins in minutes.",
  "Открыть ценовую матрицу": "Open pricing matrix",
  "Открыть инвентарь": "Open inventory",
  "Подключить Steam": "Connect Steam",
  "30 мин": "30 min",

  // ── USP cards ──────────────────────────────────────────────────────
  "BOT-исполнение": "BOT execution",
  "Мгновенный путь покупки через торгового бота":
    "Instant purchase path through a trading bot",
  "P2P-сделки": "P2P trades",
  "Прямой обмен между игроками с более низкой наценкой":
    "Direct player-to-player swaps at a lower markup",
  "SLA 30 минут": "30-minute SLA",
  "Автоматическая компенсация при просрочке окна исполнения":
    "Automatic compensation if the execution window runs overdue",
  "Открытая цена": "Transparent pricing",
  "Итоговая стоимость видна до подтверждения покупки":
    "Final cost is visible before you confirm the purchase",

  // ── Stat cards ─────────────────────────────────────────────────────
  "Лотов в каталоге": "Listings in catalog",
  "Доступно сейчас на маркетплейсе": "Available right now on the marketplace",
  "Пути исполнения": "Execution lanes",
  "Мгновенно или дешевле — выбирай сам": "Instant or cheaper — your call",
  "SLA ответа": "Response SLA",
  "Компенсация при просрочке — автоматом":
    "Overdue compensation — automatic",
  "Сделок за 24 ч": "Trades in 24 h",
  "Лотов на странице": "Listings on page",
  "Комиссия бота (макс)": "Bot fee (max)",
  "Комиссия P2P (макс)": "P2P fee (max)",
  "Итого наценка": "Total markup",
  "Мгновенное исполнение": "Instant execution",
  "До 60 мин ожидания": "Up to 60 min wait",
  "Калькулятор цены": "Price calculator",
  "Название скина": "Skin name",

  // ── Catalog filters / listings ─────────────────────────────────────
  "Поиск скинов...": "Search skins...",
  "Цена ↑": "Price ↑",
  "Цена ↓": "Price ↓",
  "Название": "Name",
  "Новизна": "Newest",
  "Мин. цена": "Min price",
  "Макс. цена": "Max price",
  "Износ: любой": "Wear: any",
  "Редкость": "Rarity",
  "Цена на карточке:": "Card price:",
  "Обе": "Both",
  "Все типы": "All types",
  "Лоты маркетплейса": "Marketplace listings",
  "{shown} из {total}": "{shown} of {total}",
  "Не удалось загрузить каталог. Проверьте API и базу данных.":
    "Failed to load the catalog. Check the API and the database.",
  "В публичном каталоге пока нет подходящих листингов. Проверьте фильтры или обновите данные инвентаря/листингов продавцов.":
    "No matching listings in the public catalog yet. Check the filters or refresh inventory / seller listings.",

  // ── How a trade works ──────────────────────────────────────────────
  "Как проходит сделка в YUDI": "How a YUDI trade works",
  "Подключи Steam": "Connect Steam",
  "Безопасный OpenID-вход и мгновенное сопоставление инвентаря с ареной.":
    "Secure OpenID sign-in and instant inventory mapping into the arena.",
  "Выбери путь": "Pick your lane",
  "BOT для мгновенного исполнения, P2P — для более низкой наценки.":
    "BOT for instant execution, P2P for a lower markup.",
  "SLA-щит": "SLA shield",
  "Таймированные окна исполнения с автоматической компенсацией при нарушении.":
    "Timed execution windows with automatic compensation on breach.",

  // ── Inventory page ─────────────────────────────────────────────────
  "Мой инвентарь Steam": "My Steam inventory",
  "Синхронизировать": "Sync",
  "Синхронизация…": "Syncing…",
  "синхронизация…": "syncing…",
  "синк": "sync",
  "только что": "just now",
  "{m} мин назад": "{m} min ago",
  "{h} ч назад": "{h} h ago",
  "{d} дн назад": "{d} d ago",
  "неизвестно, когда": "unknown",
  "предмет": "item",
  "предмета": "items",
  "предметов": "items",
  "Всего предметов": "Total items",
  "Показано": "Showing",
  "Оценочная стоимость": "Estimated value",
  "Статус": "Status",
  "кэш": "cached",
  "свежий": "fresh",
  "ошибка": "error",
  "Подключите Steam, чтобы увидеть свой инвентарь CS2, синхронизировать его и выставить предметы на продажу.":
    "Connect Steam to see your CS2 inventory, sync it and list items for sale.",
  "Показан последний успешный синк": "Showing the last successful sync",
  "Инвентарь Steam синхронизирован": "Steam inventory synchronized",
  "Загружено предметов: {n}. Объявления на маркетплейсе обновлены.":
    "Loaded {n} items. Marketplace listings updated.",
  "Не удалось синхронизировать инвентарь": "Failed to synchronize inventory",
  "Синхронизация не удалась": "Synchronization failed",
  "Steam ограничивает частоту запросов с сервера. Повторите синхронизацию через минуту.":
    "Steam is rate-limiting server requests. Retry the sync in a minute.",
  "Если инвентарь закрыт: Steam → Настройки → Конфиденциальность → «Инвентарь: Публичный», затем нажмите «Синхронизировать» ещё раз.":
    "If your inventory is private: Steam → Settings → Privacy → “Inventory: Public”, then press “Sync” again.",
  "Подождите около минуты и нажмите «Синхронизировать» ещё раз — загрузится свежая версия.":
    "Wait about a minute and press “Sync” again — a fresh copy will load.",
  "Проверьте, что инвентарь Steam публичный, и нажмите «Синхронизировать» ещё раз.":
    "Make sure your Steam inventory is public, then press “Sync” again.",
  "Показаны предметы последнего успешного синка ({time}). Подождите около минуты и синхронизируйте ещё раз.":
    "Showing items from the last successful sync ({time}). Wait about a minute and sync again.",
  "Данные последнего успешного синка": "Data from the last successful sync",
  "В инвентаре Steam не найдено предметов CS2. Убедитесь, что инвентарь публичный, и нажмите «Синхронизировать».":
    "No CS2 items found in your Steam inventory. Make sure the inventory is public and press “Sync”.",
  "Поиск по инвентарю...": "Search inventory...",
  "Ничего не найдено по текущим фильтрам.": "Nothing matches the current filters.",

  // ── Recent trades feed ─────────────────────────────────────────────
  "Последние сделки": "Latest trades",
  "сделок за 24 ч:": "trades in 24 h:",
  "Прокрутить влево": "Scroll left",
  "Прокрутить вправо": "Scroll right",
  "Лента сделок временно недоступна — обновите страницу позже.":
    "The trades feed is temporarily unavailable — refresh the page later.",
  "Сделки скоро появятся — купите первый скин и откройте ленту.":
    "Trades will appear soon — buy your first skin and open the feed.",

  // ── Reviews ────────────────────────────────────────────────────────
  "Отзывы игроков": "Player reviews",
  "отзыв": "review",
  "отзыва": "reviews",
  "отзывов": "reviews",
  "Оставить отзыв": "Leave a review",
  "Спасибо за отзыв!": "Thanks for your review!",
  "Он уже опубликован на странице маркетплейса.":
    "It is already published on the marketplace page.",
  "Не удалось сохранить отзыв": "Failed to save the review",
  "Отзывов пока нет — станьте первым, кто расскажет о сделке в YUDI ARENA.":
    "No reviews yet — be the first to tell about your YUDI ARENA trade.",
  "Ваш отзыв о YUDI ARENA": "Your review of YUDI ARENA",
  "Один отзыв на аккаунт — повторная отправка редактирует его.":
    "One review per account — resubmitting edits it.",
  "Загрузка…": "Loading…",
  "Оценка {n}": "Rating {n}",
  "Ужасно": "Awful",
  "Плохо": "Bad",
  "Нормально": "Okay",
  "Хорошо": "Good",
  "Отлично": "Great",
  "Расскажите о сделке: скорость, цены, поддержка…":
    "Tell us about the trade: speed, prices, support…",
  "Отмена": "Cancel",
  "Отправка…": "Sending…",
  "Опубликовать": "Publish",

  // ── Cabinet ────────────────────────────────────────────────────────
  "Личный кабинет": "Personal cabinet",
  "Профиль, синхронизация инвентаря Steam, история сделок и кошелёк.":
    "Profile, Steam inventory sync, trade history and wallet.",
  "Открыть профиль": "Open profile",
  "загрузка…": "loading…",
  "Весь инвентарь": "Full inventory",
  "Показаны первые {n} из {total} предметов.": "Showing first {n} of {total} items.",
  "Недавние сделки": "Recent trades",
  "Все сделки": "All trades",
  "Сделок пока нет.": "No trades yet.",
  "Кошелёк: последние записи": "Wallet: latest entries",
  "Кошелёк": "Wallet",
  "Записей пока нет.": "No entries yet.",

  // ── Auth ───────────────────────────────────────────────────────────
  "Вход на арену сделок": "Enter Trade Arena",
  "Подключите аккаунт Steam и включите живую синхронизацию инвентаря":
    "Connect your Steam account and unlock live inventory sync",
  "Сервис входа временно недоступен. Попробуйте через несколько минут.":
    "Sign-in service is temporarily unavailable. Please try again in a few minutes.",
  "Вход временно недоступен из-за проблемы с базой данных сервера. Попробуйте чуть позже.":
    "Sign-in is temporarily unavailable due to a server database issue. Please try again shortly.",
  "Не удалось завершить вход. Попробуйте снова.":
    "Login could not be completed. Please try again.",
  "Аутентификация Steam не удалась. Попробуйте снова.":
    "Steam authentication failed. Please try again.",
  "Не удалось подтвердить вход через Steam (сеть или таймаут). Попробуйте снова.":
    "Could not verify sign-in with Steam (network or timeout). Please try again.",
  "Steam отклонил подпись входа. Повторите — если ошибка повторяется, проверьте публичный URL API или защиту деплоя (см. docs/steam-auth-troubleshooting.md).":
    "Steam rejected the login signature. Please retry — if it keeps failing, the API public URL or deployment protection is misconfigured (see docs/steam-auth-troubleshooting.md).",
  "Сервис входа через Steam временно недоступен.":
    "Steam login service is temporarily unavailable.",
  "Войти через Steam": "Sign In with Steam",
  "Входя в систему, вы принимаете наши условия торговли":
    "By signing in you agree to our trading terms and conditions",
  "Steam сам решает, когда показывать дополнительное подтверждение. Если вы уже вошли на steamcommunity.com, в мобильном приложении или через Face ID, подтверждение может быть пропущено. Чтобы проверить полный сценарий, используйте приватное окно или выйдите из Steam.":
    "Steam controls extra verification prompts. If you are already signed in on steamcommunity.com, mobile app or Face ID confirmation may be skipped. Use a private window or sign out of Steam to test the full challenge flow.",
  "Зачем вход через Steam?": "Why Steam Auth?",
  "— Подтверждённое владение инвентарём Steam":
    "— Verified ownership of Steam inventory",
  "— Не нужен отдельный пароль": "— No separate password to manage",
  "— Индустриальный стандарт для торговли CS2":
    "— Industry standard for CS2 trading",

  // ── 404 ────────────────────────────────────────────────────────────
  "Страница не найдена": "Page not found",
  "Этот скин уже был продан или URL устарел.":
    "This skin was already sold or the URL is outdated.",
  "На маркет": "To the marketplace",

  // ── Admin console ──────────────────────────────────────────────────
  "Пульт управления ареной": "Arena control deck",
  "Dashboard операций, очереди исполнения, риски, выплаты, KYC и пул бота — всё в одном месте.":
    "Operations dashboard, execution queues, risk, payouts, KYC and the bot pool — all in one place.",
  "Оператор": "Operator",
  "Войдите через Steam, чтобы открыть админ-консоль.":
    "Sign in via Steam to open the admin console.",
  "Доступ только для администраторов": "Admins only",
  "Ваш аккаунт не входит в ADMIN_STEAM_IDS / ADMIN_USER_IDS. Обратитесь к владельцу проекта, чтобы получить доступ.":
    "Your account is not listed in ADMIN_STEAM_IDS / ADMIN_USER_IDS. Contact the project owner to get access.",
  "Открытые риск-флаги": "Open risk flags",
  "Выплаты в очереди": "Queued payouts",
  "Открытые тикеты": "Open tickets",
  "Задания в очереди": "Queued jobs",
  "сделок": "trades",
  "fill rate": "fill rate",
  "timeout rate": "timeout rate",
  "failures": "failures",
  "dead-letter": "dead-letter",
  "Сделки: всего": "Trades: total",
  "Сделки: 24 ч": "Trades: 24 h",
  "Выводы: в очереди": "Withdrawals: queued",
  "Выводы: просрочены": "Withdrawals: overdue",
  "Пул: мертвые задания": "Pool: dead-letter jobs",
  "Исполнитель сделок": "Trade executor",
  "Лимит заданий": "Job limit",
  "Запустить цикл": "Run cycle",
  "Исполнитель отработал": "Executor cycle finished",
  "Свипер отработал": "Sweep finished",
  "Свипер просрочек": "Overdue sweeper",
  "Лимит обхода": "Sweep limit",
  "Запустить свип": "Run sweep",
  "Истекает просроченные сделки, возвращает рефанды, сверяет офферы со Steam.":
    "Expires overdue trades, retries refunds, reconciles Steam offers.",
  "Синк каталога Steam": "Steam catalog sync",
  "Страниц": "Pages",
  "Поиск (пусто = всё)": "Search (empty = all)",
  "Синхронизировать каталог": "Sync catalog",
  "Каталог синхронизирован": "Catalog synchronized",
  "Операции со сделкой": "Trade operations",
  "Прикрепить оффер": "Attach offer",
  "Оффер прикреплён к сделке": "Offer attached to the trade",
  "Сверить оффер": "Reconcile offer",
  "Сверка со Steam выполнена": "Steam reconciliation done",
  "Завершить принудительно": "Force complete",
  "Сделка завершена вручную": "Trade completed manually",
  "Операции с выводом": "Withdrawal operations",
  "Оффер прикреплён к выводу": "Offer attached to the withdrawal",
  "Решение по выплате": "Payout decision",
  "Комментарий": "Note",
  "Одобрить": "Approve",
  "Отклонить": "Reject",
  "Применить решение": "Apply decision",
  "Решение по выплате сохранено": "Payout decision saved",
  "Решение по KYC": "KYC decision",
  "Решение по KYC сохранено": "KYC decision saved",
  "Назначить тикет": "Assign ticket",
  "Исполнитель": "Assignee",
  "Назначить": "Assign",
  "Тикет назначен": "Ticket assigned",
  "Операция не удалась": "Operation failed",
  "Смотрите консоль сервера": "Check the server console",
  "Причина": "Reason",
  "Серьёзность": "Severity",
  "Пользователь": "User",
  "Сделка": "Trade",
  "Создан": "Created",
  "Закрыть": "Resolve",
  "Флаг закрыт": "Flag resolved",
  "Флагов нет — риск-движок чист.": "No flags — the risk engine is clean.",
  "Очередь исполнения (последние 100)": "Execution queue (latest 100)",
  "Тип": "Type",
  "Вывод": "Withdrawal",
  "Попытки": "Attempts",
  "Ошибка": "Error",
  "Запуск": "Next run",
  "Очередь пуста.": "The queue is empty.",
  "Пул ликвидности бота": "Bot liquidity pool",
  "всего": "total",
  "доступно": "available",
  "В пул": "To pool",
  "Из пула": "Retire",
  "Предмет добавлен в пул бота": "Item added to the bot pool",
  "Предмет выведен из пула": "Item retired from the pool",
  "Предмет": "Item",
  "Износ": "Wear",
  "Базовая цена": "Base price",
  "Обновлён": "Updated",
  "Пул пуст — добавьте предметы из каталога.":
    "The pool is empty — add items from the catalog.",

  // ── Notifications ──────────────────────────────────────────────────
  "Уведомления": "Notifications",
  "События сделок, кошелька, поддержки и безопасности — в приложении и на email.":
    "Trade, wallet, support and security events — in-app and email.",
  "Непрочитанных": "Unread",
  "Прочитано": "Mark read",
  "Не удалось загрузить уведомления": "Failed to load notifications",
  "Не удалось отметить прочитанным": "Could not mark as read",
  "Уведомлений пока нет.": "No notifications yet.",

  // ── Trades ─────────────────────────────────────────────────────────
  "Центр управления сделками": "Trades command center",
  "Активные и исторические исполнения — в одном журнале":
    "Active and historical executions in a single log",
  "Повторить сделок": "Retry trades",
  "Сделок пока нет. Загляните на маркет, чтобы начать торговать.":
    "No trades yet. Visit the marketplace to start trading.",
  "Открыть маркетплейс": "Browse marketplace",
  "Ожидание": "Pending",
  "Оффер отправлен": "Offer sent",
  "Принята": "Accepted",
  "Отклонена": "Declined",
  "Отменена": "Cancelled",
  "Завершена": "Completed",
  "Истекла": "Expired",

  // ── Withdrawals ────────────────────────────────────────────────────
  "Контроль выводов": "Withdrawal control",
  "Заявки с SLA-трекингом — гарантия 30 минут":
    "SLA-tracked requests — 30 min guarantee",
  "30-минутный SLA": "30-minute SLA",
  "Все выводы выполняются в течение 30 минут. При нарушении дедлайна — автоматическая компенсация без заявок.":
    "Every withdrawal completes within 30 minutes. If the deadline is breached, compensation is automatic — no tickets.",
  "Повторить выводы": "Retry withdrawals",
  "Запросов на вывод пока нет.": "No withdrawal requests yet.",
  "SLA НАРУШЕН": "SLA BREACHED",
  "Время вышло": "Time expired",
  "Компенсация": "Compensation",
  "В очереди": "Queued",
  "В обработке": "Processing",
  "Отправлен": "Sent",
  "Завершён": "Completed",
  "SLA нарушен": "SLA breached",
  "Компенсирован": "Compensated",

  // ── Seller hub ─────────────────────────────────────────────────────
  "Панель продавца": "Seller dashboard",
  "Управляйте листингами, меняйте цены и снимайте предметы с продажи мгновенно.":
    "Manage listings, change prices and delist items instantly.",
  "Не удалось загрузить листинги": "Failed to load listings",
  "Не удалось обновить листинг": "Failed to update the listing",
  "Не удалось снять с продажи": "Failed to delist the item",
  "Введите корректную цену (положительное число)":
    "Enter a valid price (a positive number)",
  "Новая цена": "New price",
  "Сохранить": "Save",
  "Изменить цену": "Change price",
  "Снять с продажи": "Delist",
  "Листингов пока нет — синхронизируйте инвентарь и выставите предметы.":
    "No listings yet — sync your inventory and list your items.",

  // ── Trade detail ──────────────────────────────────────────────────
  "К сделкам": "Back to trades",
  "Сделка не найдена.": "Trade not found.",
  "Сделки": "Trades",
  "Сделка не завершена успешно:": "Trade did not complete successfully:",
  "Текущий статус:": "Current status:",
  "Разбор цены": "Price breakdown",
  "Комиссия ликвидности": "Liquidity fee",
  "Спред": "Spread",
  "Итого": "Total",
  "Покупатель": "Buyer",
  "Продавец": "Seller",
  "Создана": "Created",
  "Истекает": "Expires",
  "Стим-оффер": "Steam trade offer",

  // ── Legal page ─────────────────────────────────────────────────────
  "Право и политики": "Legal & Policies",
  "Конфиденциальность, условия, возвраты и cookie-политики, действующие на маркетплейсе.":
    "Privacy, terms, refund, and cookie policies currently active in the marketplace.",
  "Не удалось загрузить документы.": "Failed to load legal documents.",
  "Документы пока не опубликованы.": "No documents published yet.",

  // ── Buy dialog ─────────────────────────────────────────────────────
  "Подтвердить покупку": "Confirm purchase",
  "Войдите через Steam, чтобы продолжить.": "Sign in via Steam to continue.",
  "Мгновенная доставка из пула платформы": "Instant delivery from the platform pool",
  "Доставка от продавца (P2P)": "Delivery from the seller (P2P)",
  "Комиссии и spread уже включены (как в калькуляторе на /pricing).":
    "Fees and spread are already included (as in the /pricing calculator).",
  "Создание…": "Creating…",
  "Создать сделку": "Create trade",
  "Не удалось создать сделку.": "Failed to create the trade.",

  // ── Query error states ────────────────────────────────────────────
  "Неизвестная ошибка": "Unknown error",
  "Войдите, чтобы получить доступ к этому разделу.":
    "You need to sign in to access this section.",
  "Перейти ко входу": "Go to sign in",
  "Не удалось загрузить данные. Попробуйте ещё раз.":
    "Failed to load data. Please try again.",
  "Повторить": "Retry",

  // ── Item detail ────────────────────────────────────────────────────
  "На маркетплейс": "To marketplace",

  // ── PWA install prompts ───────────────────────────────────────────
  "YUDI ARENA уже установлен": "YUDI ARENA is already installed",
  "Вы работаете в режиме приложения.": "You are running in app mode.",
  "YUDI ARENA установлен": "YUDI ARENA installed",
  "Иконка появится на рабочем столе через несколько секунд.":
    "The icon will appear on your desktop in a few seconds.",
  "Устанавливаем YUDI ARENA…": "Installing YUDI ARENA…",
  "Подтвердите установку в диалоге браузера.":
    "Confirm the installation in the browser dialog.",
  "Установка приложения YUDI ARENA": "Install YUDI ARENA app",
  "Установить YUDI ARENA": "Install YUDI ARENA",
  "Как настоящее приложение: с рабочего стола, в полный экран и без адресной строки.":
    "Like a real app: from your desktop, full screen, and without the address bar.",
  "Ожидание…": "Waiting…",
  "Установить": "Install",
  "Не сейчас": "Not now",
  "Установка на iPhone / iPad": "Install on iPhone / iPad",
  "Установка на устройство": "Install on your device",
  "Safari не поддерживает автоматическую установку — добавьте вручную:":
    "Safari does not support automatic installation — add it manually:",
  "Ваш браузер не предложил установку автоматически — добавьте вручную:":
    "Your browser did not offer automatic installation — add it manually:",
  "Нажмите кнопку «Поделиться» в панели Safari (квадрат со стрелкой вверх).":
    "Tap the “Share” button in the Safari toolbar (square with an up arrow).",
  "Прокрутите список и выберите «На экран “Домой”».":
    "Scroll the list and choose “Add to Home Screen”.",
  "Подтвердите — иконка YUDI ARENA появится на рабочем столе.":
    "Confirm — the YUDI ARENA icon will appear on your desktop.",
  "Chrome / Brave: меню «⋮» → «Установить приложение…» (Install app).":
    "Chrome / Brave: menu “⋮” → “Install app…”.",
  "Edge: меню «…» → «Приложения» → «Установить сайт как приложение».":
    "Edge: menu “…” → “Apps” → “Install this site as an app”.",
  "Firefox / Safari на macOS: используйте функцию «Ярлык на рабочем столе» или drag-and-drop адреса.":
    "Firefox / Safari on macOS: use “Shortcut on desktop” or drag-and-drop the address.",
  "После установки приложение открывается в полный экран, обновляется в фоне и работает быстрее — как нативное.":
    "After installation the app opens full screen, refreshes in the background, and runs faster — like native.",

  // ── Inventory: list for sale ───────────────────────────────────────
  "Выставить на продажу": "List for sale",
  "Цена, $": "Price, $",
  "Публикация…": "Publishing…",
  "Предмет выставлен на продажу": "Item listed for sale",
  "Не удалось выставить на продажу": "Failed to list the item",
  "Покупатель увидит цену со всеми наценками (комиссия ликвидности и spread) — как в калькуляторе на /pricing.":
    "The buyer sees the price with all markups (liquidity fee and spread) — as in the /pricing calculator.",
};

/**
 * Mirror dictionary for pages whose source strings are English (older pages):
 * RU users get these translations, EN users get the source unchanged.
 */
const RU_DICT: Record<string, string> = {
  // Wallet
  "Wallet & Payouts": "Кошелёк и выплаты",
  "Available": "Доступно",
  "On Hold": "В удержании",
  "Deposit (card/paypal/crypto)": "Пополнение (карта/paypal/крипта)",
  "card": "карта",
  "paypal": "paypal",
  "crypto": "крипта",
  "Request Payout": "Запросить выплату",
  "Ledger History": "История операций",
  "No entries yet.": "Записей пока нет.",
  "Amount": "Сумма",
  "Destination": "Получатель",
  "2FA code (if enabled)": "Код 2FA (если включён)",

  // Support
  "Support Center": "Центр поддержки",
  "Create Ticket": "Создать тикет",
  "low": "низкий",
  "normal": "обычный",
  "high": "высокий",
  "urgent": "срочный",
  "My Tickets": "Мои тикеты",
  "Loading...": "Загрузка...",
  "No tickets yet.": "Тикетов пока нет.",
  "FAQ": "Частые вопросы",
  "FAQ is empty.": "FAQ пока пуст.",
  "Subject": "Тема",
  "Describe your issue": "Опишите проблему",

  // Pricing
  "Transparent Pricing Engine": "Прозрачный ценовой движок",
  "Pricing Formula": "Формула цены",
  "Liquidity fee": "Комиссия ликвидности",
  "Spread": "Спред",
  "Base Price ($)": "Базовая цена ($)",
  "Trade Type": "Тип сделки",
  "Market base": "База маркета",
  "Final price": "Итоговая цена",
  "Bot": "Bot",
  "P2P": "P2P",

  // Profile
  "Operator Profile": "Профиль оператора",

  // Item detail
  "Предмет не найден.": "Предмет не найден.",
  "No image": "Нет изображения",
  "Float Value": "Float-значение",
  "Source: Steam inventory sync": "Источник: синк инвентаря Steam",
  "— Deterministic BOT/P2P pricing with transparent formula":
    "— Детерминированные цены BOT/P2P по прозрачной формуле",
  "— Steam-authenticated ownership checks":
    "— Проверка владения через Steam-аутентификацию",
  "— SLA-backed trade operations": "— Сделки под защитой SLA",
};

function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** Translate a Russian source string (with optional {param} interpolation). */
  t: (source: string, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLang(): Lang {
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY);
    if (stored === "ru" || stored === "en") return stored;
  } catch {
    // localStorage unavailable (private mode) — fall through to navigator
  }
  if (typeof navigator !== "undefined" && navigator.language?.startsWith("ru")) {
    return "ru";
  }
  return "ru";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectInitialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // persistence is best-effort; the in-memory language still applies
    }
  }, []);

  const t = useCallback(
    (source: string, params?: Record<string, string | number>) => {
      if (lang === "en") return interpolate(EN_DICT[source] ?? source, params);
      return interpolate(RU_DICT[source] ?? source, params);
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    // Defensive fallback so a misplaced provider never crashes the UI.
    return { lang: "ru", setLang: () => {}, t: (source) => source };
  }
  return ctx;
}

/**
 * Synchronous language probe for non-React helpers (formatters, etc.):
 * LanguageProvider mirrors the active language onto <html lang>, so plain
 * functions can read it without a React context.
 */
export function currentLang(): Lang {
  if (typeof document === "undefined") return "ru";
  return document.documentElement.lang === "en" ? "en" : "ru";
}
