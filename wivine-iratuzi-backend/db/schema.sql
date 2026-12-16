CREATE DATABASE IF NOT EXISTS `parkflow`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
USE `parkflow`;

CREATE TABLE IF NOT EXISTS facilities (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  address VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  role ENUM('Owner', 'Manager', 'Attendant', 'Cashier') NOT NULL,
  facility_id VARCHAR(64),
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_users_email (email),
  CONSTRAINT fk_users_facility FOREIGN KEY (facility_id)
    REFERENCES facilities(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS parking_slots (
  id VARCHAR(64) PRIMARY KEY,
  facility_id VARCHAR(64) NOT NULL,
  label VARCHAR(30) NOT NULL,
  zone VARCHAR(80) NOT NULL,
  status ENUM('available', 'occupied', 'reserved') NOT NULL DEFAULT 'available',
  UNIQUE KEY uq_slots_facility_label (facility_id, label),
  CONSTRAINT fk_slots_facility FOREIGN KEY (facility_id)
    REFERENCES facilities(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vehicles (
  id VARCHAR(64) PRIMARY KEY,
  plate VARCHAR(20) NOT NULL,
  type ENUM('Car', 'Motorbike', 'Truck') NOT NULL,
  phone VARCHAR(30),
  photo_reference VARCHAR(500),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_vehicles_plate (plate)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS parking_sessions (
  id VARCHAR(64) PRIMARY KEY,
  ticket VARCHAR(20) NOT NULL,
  vehicle_id VARCHAR(64) NOT NULL,
  slot_id VARCHAR(64) NOT NULL,
  facility_id VARCHAR(64) NOT NULL,
  entered_at DATETIME(3) NOT NULL,
  exited_at DATETIME(3),
  status ENUM('ACTIVE', 'COMPLETED') NOT NULL,
  entry_user_id VARCHAR(64) NOT NULL,
  exit_user_id VARCHAR(64),
  fee_cents BIGINT UNSIGNED,
  active_vehicle_id VARCHAR(64)
    GENERATED ALWAYS AS (IF(status = 'ACTIVE', vehicle_id, NULL)) STORED,
  active_slot_id VARCHAR(64)
    GENERATED ALWAYS AS (IF(status = 'ACTIVE', slot_id, NULL)) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sessions_ticket (ticket),
  UNIQUE KEY uq_sessions_active_vehicle (active_vehicle_id),
  UNIQUE KEY uq_sessions_active_slot (active_slot_id),
  KEY ix_sessions_facility_status (facility_id, status, entered_at),
  CONSTRAINT fk_sessions_vehicle FOREIGN KEY (vehicle_id)
    REFERENCES vehicles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_sessions_slot FOREIGN KEY (slot_id)
    REFERENCES parking_slots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_sessions_facility FOREIGN KEY (facility_id)
    REFERENCES facilities(id) ON DELETE RESTRICT,
  CONSTRAINT fk_sessions_entry_user FOREIGN KEY (entry_user_id)
    REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_sessions_exit_user FOREIGN KEY (exit_user_id)
    REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pricing_rules (
  id VARCHAR(64) PRIMARY KEY,
  facility_id VARCHAR(64) NOT NULL,
  hourly_rate_cents INT UNSIGNED NOT NULL,
  minimum_fee_cents INT UNSIGNED NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_pricing_facility FOREIGN KEY (facility_id)
    REFERENCES facilities(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id VARCHAR(64) PRIMARY KEY,
  session_id VARCHAR(64) NOT NULL,
  amount_cents BIGINT UNSIGNED NOT NULL,
  method ENUM('CASH', 'MOBILE_MONEY') NOT NULL,
  reference VARCHAR(40) NOT NULL,
  status ENUM('PENDING', 'SUCCESS', 'FAILED', 'VOIDED') NOT NULL,
  responsible_user_id VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_payments_session (session_id),
  UNIQUE KEY uq_payments_reference (reference),
  CONSTRAINT fk_payments_session FOREIGN KEY (session_id)
    REFERENCES parking_sessions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_payments_user FOREIGN KEY (responsible_user_id)
    REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reservations (
  id VARCHAR(64) PRIMARY KEY,
  facility_id VARCHAR(64) NOT NULL,
  slot_id VARCHAR(64) NOT NULL,
  plate VARCHAR(20) NOT NULL,
  reserved_for DATETIME(3) NOT NULL,
  status ENUM('BOOKED', 'CANCELLED') NOT NULL DEFAULT 'BOOKED',
  created_by VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_reservations_facility_date (facility_id, status, reserved_for),
  CONSTRAINT fk_reservations_facility FOREIGN KEY (facility_id)
    REFERENCES facilities(id) ON DELETE RESTRICT,
  CONSTRAINT fk_reservations_slot FOREIGN KEY (slot_id)
    REFERENCES parking_slots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_reservations_user FOREIGN KEY (created_by)
    REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  facility_id VARCHAR(64),
  user_id VARCHAR(64),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(64),
  details JSON NOT NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_audit_facility_time (facility_id, created_at),
  CONSTRAINT fk_audit_facility FOREIGN KEY (facility_id)
    REFERENCES facilities(id) ON DELETE RESTRICT,
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- DEMO SEED DATA
INSERT IGNORE INTO facilities (id, name, address)
VALUES ('facility-kigali-city-tower', 'Kigali City Tower', 'Kigali, Rwanda');

INSERT IGNORE INTO users (id, name, email, password_hash, role, facility_id)
VALUES
  ('user-aline-uwase', 'Aline Uwase', 'aline@parkflow.rw',
   '$2b$10$zEl66qIKNF5mvxAC0/kxe.M6CBcJcCXg5yRtJZZFGOxO0ZEPAZRyi',
   'Manager', 'facility-kigali-city-tower'),
  ('user-demo-owner', 'ParkFlow Owner', 'owner@parkflow.rw',
   '$2b$10$zEl66qIKNF5mvxAC0/kxe.M6CBcJcCXg5yRtJZZFGOxO0ZEPAZRyi',
   'Owner', 'facility-kigali-city-tower');

INSERT IGNORE INTO pricing_rules
  (id, facility_id, hourly_rate_cents, minimum_fee_cents, active)
VALUES ('pricing-kigali-standard', 'facility-kigali-city-tower', 50000, 50000, 1);

INSERT IGNORE INTO parking_slots (id, facility_id, label, zone, status)
VALUES
  ('slot-A01', 'facility-kigali-city-tower', 'A01', 'Zone A', 'occupied'),
  ('slot-A02', 'facility-kigali-city-tower', 'A02', 'Zone A', 'available'),
  ('slot-A03', 'facility-kigali-city-tower', 'A03', 'Zone A', 'occupied'),
  ('slot-A04', 'facility-kigali-city-tower', 'A04', 'Zone A', 'available'),
  ('slot-A05', 'facility-kigali-city-tower', 'A05', 'Zone A', 'occupied'),
  ('slot-A06', 'facility-kigali-city-tower', 'A06', 'Zone A', 'reserved'),
  ('slot-A07', 'facility-kigali-city-tower', 'A07', 'Zone A', 'available'),
  ('slot-A08', 'facility-kigali-city-tower', 'A08', 'Zone A', 'occupied'),
  ('slot-A09', 'facility-kigali-city-tower', 'A09', 'Zone A', 'available'),
  ('slot-A10', 'facility-kigali-city-tower', 'A10', 'Zone A', 'occupied'),
  ('slot-A11', 'facility-kigali-city-tower', 'A11', 'Zone A', 'available'),
  ('slot-A12', 'facility-kigali-city-tower', 'A12', 'Zone A', 'occupied'),
  ('slot-A13', 'facility-kigali-city-tower', 'A13', 'Zone A', 'reserved'),
  ('slot-A14', 'facility-kigali-city-tower', 'A14', 'Zone A', 'occupied'),
  ('slot-A15', 'facility-kigali-city-tower', 'A15', 'Zone A', 'available'),
  ('slot-A16', 'facility-kigali-city-tower', 'A16', 'Zone A', 'occupied');

INSERT IGNORE INTO vehicles (id, plate, type)
VALUES
  ('vehicle-demo-1', 'RAC 808 D', 'Car'),
  ('vehicle-demo-2', 'RAH 214 E', 'Motorbike'),
  ('vehicle-demo-3', 'RAG 901 D', 'Car'),
  ('vehicle-demo-4', 'RAJ 620 A', 'Truck'),
  ('vehicle-demo-5', 'RAE 456 B', 'Car'),
  ('vehicle-demo-6', 'RAK 074 B', 'Car'),
  ('vehicle-demo-7', 'RAD 518 C', 'Motorbike'),
  ('vehicle-demo-8', 'RAB 123 C', 'Car');

INSERT IGNORE INTO parking_sessions
  (id, ticket, vehicle_id, slot_id, facility_id, entered_at, status, entry_user_id)
VALUES
  ('session-demo-1', 'PF-24001', 'vehicle-demo-1', 'slot-A01', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 17 MINUTE), 'ACTIVE', 'user-aline-uwase'),
  ('session-demo-2', 'PF-24002', 'vehicle-demo-2', 'slot-A03', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 34 MINUTE), 'ACTIVE', 'user-aline-uwase'),
  ('session-demo-3', 'PF-24003', 'vehicle-demo-3', 'slot-A05', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 51 MINUTE), 'ACTIVE', 'user-aline-uwase'),
  ('session-demo-4', 'PF-24004', 'vehicle-demo-4', 'slot-A08', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 68 MINUTE), 'ACTIVE', 'user-aline-uwase'),
  ('session-demo-5', 'PF-24005', 'vehicle-demo-5', 'slot-A10', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 85 MINUTE), 'ACTIVE', 'user-aline-uwase'),
  ('session-demo-6', 'PF-24006', 'vehicle-demo-6', 'slot-A12', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 102 MINUTE), 'ACTIVE', 'user-aline-uwase'),
  ('session-demo-7', 'PF-24007', 'vehicle-demo-7', 'slot-A14', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 119 MINUTE), 'ACTIVE', 'user-aline-uwase'),
  ('session-demo-8', 'PF-24008', 'vehicle-demo-8', 'slot-A16', 'facility-kigali-city-tower',
   DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 136 MINUTE), 'ACTIVE', 'user-aline-uwase');
