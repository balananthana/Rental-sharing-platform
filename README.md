# RENTIQUE

RENTIQUE is a responsive rental marketplace backed by Express, MongoDB, and Mongoose. User and administrator accounts use one shared login and registration form. Listings, category definitions, rental requests, delivery addresses and tracking, notifications, and simulated payment records are stored in MongoDB.

## Requirements

- Node.js 18 or newer
- MongoDB Community Server or MongoDB Atlas
- No payment provider keys are required for the DEMO MODE rental flow

## Local setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create the private environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Configure `.env`:

   - Set `MONGODB_URI` to your local MongoDB URI or Atlas connection string.
   - Replace `JWT_SECRET` with a unique random value of at least 32 characters.
   - Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to the administrator's email and a private password of at least 12 characters. Both must be set or both left empty. On startup, RENTIQUE creates or updates this account as the sole configured admin and hashes the password before saving it. Registration never accepts a role.
   - Razorpay credentials are not required. The rental request and payment flow runs entirely in DEMO MODE and does not collect payment details or charge money. Optional Razorpay test credentials are only used by the retained legacy test-payment API; live Razorpay keys are rejected.

   Keep `.env` private. It is ignored by Git. Never put the Razorpay secret or JWT secret in browser code.

4. Start MongoDB, then load the example marketplace listings:

   ```sh
   npm run seed
   ```

   Seeding is repeat-safe. It adds missing default categories and only adds the listings needed to bring each built-in category to at least eight available rentals. Existing listings and user-created data are never overwritten. The RENTIQUE Studio seed profile is not a login account.

5. Start the website:

   ```sh
   npm start
   ```

6. Visit [http://localhost:3000](http://localhost:3000). For automatic server restarts during development, use `npm run dev`.

## How authentication and permissions work

- All users and admins use the same login/register dialog.
- Passwords use salted scrypt hashes in MongoDB. Authenticated requests use seven-day signed JWTs.
- The server loads the account's current role from MongoDB for every protected request; it does not trust a role supplied by the browser or a stale JWT claim.
- Admin credentials come from `.env`. The `/admin` page is served only after the server verifies the HttpOnly admin session cookie and the account's database role. Admin API routes also require a valid JWT and the `admin` database role.
- User and admin API permissions are separate. Users can access only their own profile, listings, rental requests, incoming requests, notifications, and payment history. Listing owners see delivery details only for requests on their own listings.
- The user dashboard includes Overview, My Listings, Incoming Requests, My Rental Requests, Active Rentals, Rental History, My Profile, Notifications, and Payment History.
- The protected admin dashboard includes database-backed Overview and Reports, User Management, Listing Management, Category Management, Rental Requests, Demo Owner, Delivery Management, and Payment Records.
- Admin can disable user accounts, edit listing details and images, remove listings from the marketplace without deleting rental/payment history, manage categories, requests and delivery tracking, and inspect payment records. Product image uploads are validated and stored in MongoDB GridFS. The **Demo Owner** section operates on existing RENTIQUE Studio listings; it does not create an account.

## DEMO MODE rental and payment flow

1. In the listing dialog, choose a start date and rental duration. The total is calculated as price per day multiplied by rental days.
2. Enter and review the full delivery address, then send the rental request. The renter sees it in My Rental Requests; the owner sees it under Incoming Requests, including the delivery address.
3. The owner accepts or rejects the request. For RENTIQUE Studio listings, an admin does this from **Demo Owner**. Users can cancel their own pending requests. After acceptance, the renter sees **Pay Now**.
4. Choose a simulated UPI, Card, or Net Banking option and select **Confirm Demo Payment**. RENTIQUE records a DEMO MODE payment and confirms the booking.
5. Admin advances tracking through Order Confirmed, Out for Delivery, Delivered, and Returned. The renter sees the current status in Active Rentals and Rental History.
6. User notifications, request statuses, delivery details, and payment records remain associated with the relevant MongoDB records.

The simulated screen does not ask for or store card numbers, CVV, UPI IDs/PINs, or bank details. It creates no real payment and charges no money.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/categories`, `GET /api/categories/catalog`
- User-only: `PATCH /api/users/me`, `GET /api/dashboard/overview`, `GET /api/notifications/mine`, `PATCH /api/notifications/:id/read`
- `GET /api/products`, `GET /api/products/mine`, `GET /api/products/:id`
- `POST /api/products`, `PATCH /api/products/:id`, `DELETE /api/products/:id`
- `GET /api/payments/mine`, `POST /api/payments/demo/confirm`
- `POST /api/rentals`, `GET /api/rentals/mine`, `GET /api/rentals/requests`, `PATCH /api/rentals/:id/status`
- Admin-only: `GET /api/admin/overview`, user, listing, category, rental, payment and Demo Owner APIs, plus `GET /api/admin/deliveries` and `PATCH /api/admin/deliveries/:id/status`
- Admin listing management: `PATCH /api/admin/products/:id`, `DELETE /api/admin/products/:id` (soft removal), `POST /api/admin/products/:id/image`; uploaded images are served by `GET /api/images/:id`
- `GET /api/health`

Payment `amount` is stored in integer paise with `currency: INR`; booking IDs, selected simulated payment method, demo payment ID, account, product, and payment status are persisted in MongoDB.

## Integration tests

The isolated API integration suite requires a reachable MongoDB instance and `RENTIQUE_RUN_INTEGRATION=true` in the test process. It creates and drops a uniquely named test database, exercises signup/login, repeat-safe seeding, listing ownership, request cancellation/acceptance, delivery addresses, demo payment, tracking, notifications, category management, and dashboard permissions. The default `npm test` runs the model tests and skips the integration suite.

Listings can use validated HTTP(S) image URLs or admin-uploaded JPEG, PNG, and WebP files (up to 5 MB) stored in MongoDB GridFS. Marketplace image fallback appears only when a listing image is missing or fails to load. The active rental payment flow is simulation only and never handles real payment details or charges.
