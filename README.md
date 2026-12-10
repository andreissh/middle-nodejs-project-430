# Бекенд для бронирования авиабилетов (Node.js)

[![hexlet-check](https://github.com/andreissh/middle-nodejs-project-430/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/andreissh/middle-nodejs-project-430/actions)
[![CI](https://github.com/andreissh/middle-nodejs-project-430/actions/workflows/ci.yml/badge.svg)](https://github.com/andreissh/middle-nodejs-project-430/actions)

Реализуйте бекенд сервиса бронирования авиабилетов: справочник городов, поиск рейсов,
оформление, просмотр и отмену брони. Код на TypeScript, данные храните в PostgreSQL,
фреймворк выбираете сами.
Фронтенд предоставляет Хекслет — готовое приложение, которое подключается к вашему API
и работает только тогда, когда API отвечает по описанному контракту.

Учебный проект Хекслета: https://ru.hexlet.io/programs/middle-nodejs
Как это должно работать: https://files.hexlet.app/a/5bi6gu

## Стек

- **Язык**: TypeScript (Node.js 26+)
- **Фреймворк**: Fastify
- **База данных и миграции**: PostgreSQL, Drizzle ORM
- **Спецификация API**: TypeSpec / OpenAPI
- **Мониторинг**: Sentry

## Установка и запуск

```bash
git clone https://github.com/andreissh/middle-nodejs-project-430.git
cd middle-nodejs-project-430
cp .env.example .env
# Укажите вашу строчку подключения к БД в .env в переменной DATABASE_URL

make install
make build
make start
```

## Деплой

Приложение развёрнуто на Render: [https://middle-nodejs-project-430-biuh.onrender.com](https://middle-nodejs-project-430-biuh.onrender.com)

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.
