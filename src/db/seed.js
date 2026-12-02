import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { pool, withTransaction } from './pool.js';

function createDentalXraySvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <rect width="640" height="360" fill="#0f172a"/>
  <text x="24" y="34" fill="#94a3b8" font-family="monospace" font-size="14">SYNTHETIC DENTAL BITEWING — CASE DEN-001 / PAT-0001 (ILLUSTRATIVE ONLY)</text>
  <g stroke="#cbd5e1" stroke-width="2" fill="#1e293b">
    <rect x="110" y="95" width="76" height="110" rx="16"/>
    <rect x="200" y="90" width="84" height="115" rx="18"/>
    <rect x="300" y="92" width="88" height="118" rx="18"/>
    <rect x="404" y="100" width="74" height="106" rx="16"/>
  </g>
  <circle cx="242" cy="148" r="14" fill="#f59e0b" fill-opacity="0.55" stroke="#fbbf24" stroke-width="2"/>
  <circle cx="332" cy="152" r="12" fill="#f59e0b" fill-opacity="0.55" stroke="#fbbf24" stroke-width="2"/>
  <text x="136" y="232" fill="#e2e8f0" font-family="sans-serif" font-size="13">18</text>
  <text x="232" y="232" fill="#fbbf24" font-family="sans-serif" font-size="13" font-weight="bold">17 (Caries)</text>
  <text x="328" y="232" fill="#fbbf24" font-family="sans-serif" font-size="13" font-weight="bold">16 (Caries)</text>
  <text x="434" y="232" fill="#e2e8f0" font-family="sans-serif" font-size="13">15</text>
</svg>`;
}

function createPodiatryPressureSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <rect width="640" height="360" fill="#f8fafc"/>
  <text x="24" y="34" fill="#334155" font-family="monospace" font-size="14">SYNTHETIC PLANTAR PRESSURE MAP — CASE POD-001 / RIGHT FOOT (ILLUSTRATIVE ONLY)</text>
  <path d="M270 70 C330 65, 375 110, 365 180 C355 245, 355 295, 320 315 C280 330, 245 300, 250 250 C255 200, 225 140, 270 70 Z" fill="#e2e8f0" stroke="#475569" stroke-width="2.5"/>
  <ellipse cx="305" cy="275" rx="34" ry="26" fill="#ef4444" fill-opacity="0.5" stroke="#dc2626" stroke-width="2"/>
  <ellipse cx="318" cy="122" rx="40" ry="24" fill="#f59e0b" fill-opacity="0.4" stroke="#d97706" stroke-width="2"/>
  <text x="360" y="280" fill="#b91c1c" font-family="sans-serif" font-size="13" font-weight="bold">Calcaneal / Heel Peak Pressure</text>
  <text x="372" y="126" fill="#b45309" font-family="sans-serif" font-size="13">Metatarsal Load Zone</text>
</svg>`;
}

async function writeSeedAttachment(storageKey, contents) {
  await fs.mkdir(config.uploadDir, { recursive: true });
  const filePath = path.join(config.uploadDir, storageKey);
  const buffer = Buffer.from(contents, 'utf8');
  await fs.writeFile(filePath, buffer);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { fileSizeBytes: buffer.length, sha256 };
}

export async function seedDatabase() {
  const existing = await pool.query("SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'");
  if (existing.rows.length > 0) {
    console.log('[seed] Seed data already present; skipping.');
    return;
  }

  const passwordHash = await bcrypt.hash('DemoPass123!', 10);

  await withTransaction(async (client) => {
    // 1. Users (all 6 roles)
    const userRes = await client.query(
      `INSERT INTO users (username, email, full_name, password_hash, role_code)
       VALUES
         ('receptionist', 'anna.lopez@mcms.local',   'Anna Lopez',       $1, 'ADMIN_RECEPTIONIST'),
         ('dr.brown',     'michael.brown@mcms.local','Dr. Michael Brown',$1, 'DENTIST'),
         ('dr.wilson',    'sarah.wilson@mcms.local', 'Dr. Sarah Wilson', $1, 'PODIATRIST'),
         ('dr.garcia',    'elena.garcia@mcms.local', 'Dr. Elena Garcia', $1, 'OTHER_SPECIALIST'),
         ('finance',      'marcus.vance@mcms.local', 'Marcus Vance',     $1, 'FINANCE_ACCOUNTANT'),
         ('sysadmin',     'clara.admin@mcms.local',  'Clara Admin',      $1, 'SYSTEM_ADMIN')
       RETURNING user_id, username`,
      [passwordHash]
    );
    const users = Object.fromEntries(userRes.rows.map((r) => [r.username, r.user_id]));

    // 2. Specialties lookup
    const specRes = await client.query('SELECT specialty_id, code FROM specialties');
    const specs = Object.fromEntries(specRes.rows.map((r) => [r.code, r.specialty_id]));

    // 3. Specialists
    const spRes = await client.query(
      `INSERT INTO specialists (user_id, specialty_id, license_number, professional_title)
       VALUES
         ($1, $2, 'DEN-LIC-1042', 'Senior Dental Surgeon'),
         ($3, $4, 'POD-LIC-2089', 'Lead Podiatrist'),
         ($5, $6, 'DER-LIC-3115', 'Consultant Dermatologist')
       RETURNING specialist_id, license_number`,
      [
        users['dr.brown'], specs.DENTISTRY,
        users['dr.wilson'], specs.PODIATRY,
        users['dr.garcia'], specs.DERMATOLOGY,
      ]
    );
    const drBrownId = spRes.rows.find((r) => r.license_number === 'DEN-LIC-1042').specialist_id;
    const drWilsonId = spRes.rows.find((r) => r.license_number === 'POD-LIC-2089').specialist_id;
    const drGarciaId = spRes.rows.find((r) => r.license_number === 'DER-LIC-3115').specialist_id;

    // 4. Rooms
    const roomRes = await client.query(
      `INSERT INTO rooms (room_code, name, specialty_id)
       VALUES
         ('DENT-1', 'Dental Suite 1',       $1),
         ('POD-1',  'Podiatry Suite 1',     $2),
         ('DERM-1', 'Dermatology Suite 1',  $3),
         ('CONS-1', 'Consultation Room A',  NULL)
       RETURNING room_id, room_code`,
      [specs.DENTISTRY, specs.PODIATRY, specs.DERMATOLOGY]
    );
    const rooms = Object.fromEntries(roomRes.rows.map((r) => [r.room_code, r.room_id]));

    // 5. Payment rules (60% Dentistry & Podiatry per Appendix F, 55% Dermatology)
    const ruleRes = await client.query(
      `INSERT INTO payment_rules (specialty_id, calculation_type, rate_percentage, effective_from, created_by_user_id)
       VALUES
         ($1, 'PERCENTAGE_OF_ACTUAL_COST', 60.00, '2026-01-01', $4),
         ($2, 'PERCENTAGE_OF_ACTUAL_COST', 60.00, '2026-01-01', $4),
         ($3, 'PERCENTAGE_OF_ACTUAL_COST', 55.00, '2026-01-01', $4)
       RETURNING payment_rule_id, specialty_id`,
      [specs.DENTISTRY, specs.PODIATRY, specs.DERMATOLOGY, users.sysadmin]
    );
    const dentalRuleId = ruleRes.rows.find((r) => r.specialty_id === specs.DENTISTRY).payment_rule_id;
    const podiatryRuleId = ruleRes.rows.find((r) => r.specialty_id === specs.PODIATRY).payment_rule_id;

    // 6. Patients (John Smith PAT-0001 + Mary Jones PAT-0002 + Peter White PAT-0003)
    const patRes = await client.query(
      `INSERT INTO patients (
         patient_code, first_name, last_name, date_of_birth, phone, email, address,
         emergency_contact_name, emergency_contact_phone, general_medical_notes,
         registration_date, created_by_user_id
       ) VALUES
         ('PAT-0001', 'John',  'Smith', '1985-05-15', '+34 600 000 000', 'john@example.com',  'Madrid, Spain',
          'Jane Smith', '+34 600 000 001',
          'No known drug allergies. Mild penicillin sensitivity noted in 2022; monitor during dental procedures.',
          '2026-11-17', $1),
         ('PAT-0002', 'Mary',  'Jones', '1978-09-22', '+34 611 222 333', 'mary.jones@example.com', 'Valencia, Spain',
          'Thomas Jones', '+34 611 222 334',
          'Type 2 diabetes controlled with diet. Requires regular podiatry foot screening.',
          '2026-11-18', $1),
         ('PAT-0003', 'Peter', 'White', '1992-03-08', '+34 622 444 555', 'peter.white@example.com', 'Seville, Spain',
          'Laura White', '+34 622 444 556',
          'No known allergies. History of sports ankle sprain.',
          '2026-11-20', $1)
       RETURNING patient_id, patient_code`,
      [users.receptionist]
    );
    const pats = Object.fromEntries(patRes.rows.map((r) => [r.patient_code, r.patient_id]));

    // 7. Clinical Cases
    // John Smith: DEN-001 (AUDITED) and POD-001 (AUDITED)
    // Mary Jones: POD-002 (SUBMITTED_FOR_AUDIT — ready for live audit test)
    // Peter White: DEN-002 (IN_PROGRESS — ready for live edit/lock test) and DER-001 (OPEN — Other Specialist)
    const caseRes = await client.query(
      `INSERT INTO clinical_cases (
         case_code, patient_id, specialty_id, responsible_specialist_id,
         primary_diagnosis, status, opened_date, completed_date
       ) VALUES
         ('DEN-001', $1, $4, $7, 'Dental caries (teeth 16, 17)', 'AUDITED', '2026-11-20', '2026-11-24'),
         ('POD-001', $1, $5, $8, 'Plantar fasciitis (right foot)', 'AUDITED', '2026-11-22', '2026-11-24'),
         ('POD-002', $2, $5, $8, 'Diabetic callus & metatarsalgia', 'SUBMITTED_FOR_AUDIT', '2026-11-25', '2026-11-30'),
         ('DEN-002', $3, $4, $7, 'Impacted wisdom tooth evaluation (tooth 48)', 'IN_PROGRESS', '2026-11-28', NULL),
         ('DER-001', $3, $6, $9, 'Benign melanocytic nevus monitoring', 'OPEN', '2026-11-29', NULL)
       RETURNING case_id, case_code`,
      [
        pats['PAT-0001'], pats['PAT-0002'], pats['PAT-0003'],
        specs.DENTISTRY, specs.PODIATRY, specs.DERMATOLOGY,
        drBrownId, drWilsonId, drGarciaId,
      ]
    );
    const cases = Object.fromEntries(caseRes.rows.map((r) => [r.case_code, r.case_id]));

    // 8. Clinical Records & Specialty Subtypes
    const denRecRes = await client.query(
      `INSERT INTO clinical_records (case_id, author_specialist_id, visit_date, clinical_observations, doctor_notes, specialty_data)
       VALUES ($1, $2, '2026-11-20',
         'Two cavities detected on upper right molars (16, 17). Mild occlusal wear noted.',
         'Sample note: two restoration procedures proposed and completed without complications.',
         $3::jsonb)
       RETURNING record_id`,
      [
        cases['DEN-001'],
        drBrownId,
        JSON.stringify({
          affected_teeth_fdi: ['16', '17'],
          treatment_type: 'Dental restoration',
          radiograph_findings: 'Bitewing X-ray shows dentin-level caries on 16 (occlusal) and 17 (mesial).',
        }),
      ]
    );
    const denRecId = denRecRes.rows[0].record_id;

    await client.query(
      `INSERT INTO dental_clinical_details (
         record_id, affected_teeth_fdi, treatment_type, odontogram_annotations, radiograph_findings, periodontal_notes
       ) VALUES ($1, $2, 'Dental restoration', $3::jsonb, $4, $5)`,
      [
        denRecId,
        ['16', '17'],
        JSON.stringify({
          '16': { status: 'CARIES_RESTORED', surfaces: ['O'], material: 'Composite resin' },
          '17': { status: 'CARIES_RESTORED', surfaces: ['M', 'O'], material: 'Composite resin' },
        }),
        'Bitewing radiograph confirms Class I/II carious lesions on 16 and 17 without pulpal involvement.',
        'Gingival margins healthy; probing depths 2-3 mm.',
      ]
    );

    const podRecRes = await client.query(
      `INSERT INTO clinical_records (case_id, author_specialist_id, visit_date, clinical_observations, doctor_notes, specialty_data)
       VALUES ($1, $2, '2026-11-22',
         'Heel pain during walking, worse on first steps in the morning. Focal tenderness over medial calcaneal tubercle.',
         'Sample note: three physical therapy sessions proposed; patient progressed rapidly across two sessions.',
         $3::jsonb)
       RETURNING record_id`,
      [
        cases['POD-001'],
        drWilsonId,
        JSON.stringify({
          affected_area: 'RIGHT_FOOT',
          treatment_type: 'Physical therapy',
          gait_assessment: 'Antalgic heel-strike on right side',
        }),
      ]
    );
    const podRecId = podRecRes.rows[0].record_id;

    await client.query(
      `INSERT INTO podiatry_clinical_details (
         record_id, affected_area, treatment_type, gait_assessment, pressure_distribution,
         mobility_assessment, skin_assessment, nail_assessment, foot_diagram_annotations
       ) VALUES ($1, 'RIGHT_FOOT', 'Physical therapy', $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        podRecId,
        'Antalgic right heel strike with mild compensatory forefoot loading.',
        'Elevated peak plantar pressure over medial calcaneal heel zone.',
        'Reduced ankle dorsiflexion (8 deg right vs 14 deg left); gastrocnemius tightness.',
        'Intact skin, mild heel xerosis, no ulceration.',
        'Nails normal thickness and contour; no onychomycosis.',
        JSON.stringify({
          zones: {
            right_heel: { severity: 'MODERATE', note: 'Focal plantar fascia insertion tenderness' },
            right_arch: { severity: 'MILD', note: 'Responsive to taping and stretching' },
          },
        }),
      ]
    );

    // Additional clinical record for Mary Jones POD-002 & Peter White DER-001
    const pod2RecRes = await client.query(
      `INSERT INTO clinical_records (case_id, author_specialist_id, visit_date, clinical_observations, doctor_notes)
       VALUES ($1, $2, '2026-11-25', 'Hyperkeratotic callus under 2nd/3rd metatarsal heads.', 'Debridement and custom offloading insole fitted.')
       RETURNING record_id`,
      [cases['POD-002'], drWilsonId]
    );
    await client.query(
      `INSERT INTO podiatry_clinical_details (
         record_id, affected_area, treatment_type, gait_assessment, pressure_distribution,
         mobility_assessment, skin_assessment, nail_assessment
       ) VALUES ($1, 'BILATERAL', 'Callus debridement & orthotic offloading', 'Symmetric cadence', 'Forefoot overload', 'Full ankle ROM', 'Localized plantar hyperkeratosis', 'Thickened hallux nails')`,
      [pod2RecRes.rows[0].record_id]
    );

    await client.query(
      `INSERT INTO clinical_records (case_id, author_specialist_id, visit_date, clinical_observations, doctor_notes, specialty_data)
       VALUES ($1, $2, '2026-11-29', '6mm symmetrical pigmented macule on left forearm.', 'Baseline dermoscopy recorded; annual review scheduled.', $3::jsonb)`,
      [
        cases['DER-001'],
        drGarciaId,
        JSON.stringify({
          lesion_location: 'Left dorsal forearm',
          fitzpatrick_skin_type: 'III',
          treatment_type: 'Dermoscopic monitoring',
          dermoscopy_findings: 'Regular pigment network, no atypical globules',
          follow_up_interval_weeks: 24,
        }),
      ]
    );

    // 9. Attachments on John Smith's DEN-001 and POD-001
    const xrayFile = await writeSeedAttachment('seed-den-001-bitewing.svg', createDentalXraySvg());
    const footFile = await writeSeedAttachment('seed-pod-001-pressure.svg', createPodiatryPressureSvg());

    await client.query(
      `INSERT INTO attachments (
         patient_id, case_id, clinical_record_id, category, file_name, storage_key,
         mime_type, file_size_bytes, sha256_checksum, description, uploaded_by_user_id
       ) VALUES
         ($1, $2, $3, 'XRAY', 'dental-bitewing-16-17.svg', 'seed-den-001-bitewing.svg',
          'image/svg+xml', $4, $5, 'Illustrative bitewing radiograph showing teeth 16 and 17', $6),
         ($1, $7, $8, 'ASSESSMENT_IMAGE', 'right-foot-pressure-map.svg', 'seed-pod-001-pressure.svg',
          'image/svg+xml', $9, $10, 'Illustrative plantar pressure map for right heel', $11)`,
      [
        pats['PAT-0001'],
        cases['DEN-001'], denRecId, xrayFile.fileSizeBytes, xrayFile.sha256, users['dr.brown'],
        cases['POD-001'], podRecId, footFile.fileSizeBytes, footFile.sha256, users['dr.wilson'],
      ]
    );

    // 10. Appointments & Mock Reminders
    // John Smith historical + Today's schedule (Appendix H) for Mary Jones & Peter White
    const today = new Date();
    const todayAt = (hour, min) => {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hour, min, 0));
      return d.toISOString();
    };

    const aptRes = await client.query(
      `INSERT INTO appointments (
         appointment_code, patient_id, specialist_id, specialty_id, case_id, room_id,
         scheduled_start, duration_minutes, appointment_type, status, notes, created_by_user_id
       ) VALUES
         ('APT-1001', $1, $4, $6,  $8,  $11, '2026-11-20T10:30:00Z', 45, 'Initial consultation',   'COMPLETED', 'Dental exam and bitewing X-ray', $13),
         ('APT-1002', $1, $5, $7,  $9,  $12, '2026-11-22T11:00:00Z', 45, 'Initial foot assessment','COMPLETED', 'Right heel pain evaluation',     $13),
         ('APT-1003', $1, $4, $6,  $8,  $11, $14,                    30, 'Follow-up check',        'CONFIRMED', 'Post-restoration checkup',       $13),
         ('APT-1004', $2, $5, $7,  $10, $12, $15,                    45, 'Podiatry follow-up',     'CONFIRMED', 'Orthotic fit evaluation',        $13),
         ('APT-1005', $3, $4, $6,  NULL,$11, $16,                    45, 'Wisdom tooth consult',   'PENDING',   'Evaluate tooth 48 radiograph',   $13)
       RETURNING appointment_id, appointment_code, scheduled_start`,
      [
        pats['PAT-0001'], pats['PAT-0002'], pats['PAT-0003'],
        drBrownId, drWilsonId,
        specs.DENTISTRY, specs.PODIATRY,
        cases['DEN-001'], cases['POD-001'], cases['POD-002'],
        rooms['DENT-1'], rooms['POD-1'],
        users.receptionist,
        todayAt(9, 0),
        todayAt(10, 30),
        todayAt(11, 30),
      ]
    );

    for (const apt of aptRes.rows) {
      const sendAt = new Date(new Date(apt.scheduled_start).getTime() - 24 * 60 * 60 * 1000).toISOString();
      const isPast = apt.appointment_code === 'APT-1001' || apt.appointment_code === 'APT-1002';
      await client.query(
        `INSERT INTO appointment_reminders (
           appointment_id, channel, lead_time_minutes, scheduled_send_at, delivery_status, sent_at, provider_response
         ) VALUES ($1, $2, 1440, $3, $4, $5, $6)`,
        [
          apt.appointment_id,
          apt.appointment_code === 'APT-1002' ? 'SMS' : 'EMAIL',
          sendAt,
          isPast ? 'SENT' : 'SCHEDULED',
          isPast ? sendAt : null,
          isPast ? 'MOCK-OK: Dispatched 24h prior to visit' : null,
        ]
      );
    }

    // 11. Treatment Plans (Estimates: DEN-001 €200, POD-001 €140; POD-002 €150)
    const denPlanRes = await client.query(
      `INSERT INTO treatment_plans (
         case_id, summary, planned_sessions, estimated_cost, approval_status,
         budget_overrun_flagged, approved_by_user_id, approved_at, created_by_user_id
       ) VALUES ($1, 'Examination/X-ray; two composite restorations (teeth 16, 17); follow-up', 2, 200.00,
                 'APPROVED', FALSE, $2, '2026-11-20T12:00:00Z', $3)
       RETURNING plan_id`,
      [cases['DEN-001'], users.finance, users['dr.brown']]
    );
    await client.query(
      `INSERT INTO treatment_plan_items (plan_id, procedure_name, session_count, unit_estimated_cost)
       VALUES
         ($1, 'Dental examination & bitewing X-ray', 1, 40.00),
         ($1, 'Composite restoration (tooth 16)', 1, 80.00),
         ($1, 'Composite restoration (tooth 17)', 1, 80.00)`,
      [denPlanRes.rows[0].plan_id]
    );

    const podPlanRes = await client.query(
      `INSERT INTO treatment_plans (
         case_id, summary, planned_sessions, estimated_cost, approval_status,
         budget_overrun_flagged, approved_by_user_id, approved_at, created_by_user_id
       ) VALUES ($1, 'Initial assessment; plantar fascia physical therapy (3 sessions); follow-up', 3, 140.00,
                 'APPROVED', FALSE, $2, '2026-11-22T12:30:00Z', $3)
       RETURNING plan_id`,
      [cases['POD-001'], users.finance, users['dr.wilson']]
    );
    await client.query(
      `INSERT INTO treatment_plan_items (plan_id, procedure_name, session_count, unit_estimated_cost)
       VALUES
         ($1, 'Initial biomechanical & gait assessment', 1, 50.00),
         ($1, 'Physical therapy & ultrasound session', 2, 30.00),
         ($1, 'Follow-up evaluation', 1, 30.00)`,
      [podPlanRes.rows[0].plan_id]
    );

    const pod2PlanRes = await client.query(
      `INSERT INTO treatment_plans (
         case_id, summary, planned_sessions, estimated_cost, approval_status,
         budget_overrun_flagged, approved_by_user_id, approved_at, created_by_user_id
       ) VALUES ($1, 'Callus debridement and custom offloading orthotics', 2, 150.00,
                 'APPROVED', FALSE, $2, '2026-11-25T15:00:00Z', $3)
       RETURNING plan_id`,
      [cases['POD-002'], users.finance, users['dr.wilson']]
    );
    await client.query(
      `INSERT INTO treatment_plan_items (plan_id, procedure_name, session_count, unit_estimated_cost)
       VALUES
         ($1, 'Therapeutic callus debridement', 1, 60.00),
         ($1, 'Custom metatarsal offloading insole', 1, 90.00)`,
      [pod2PlanRes.rows[0].plan_id]
    );

    // 12. Budgets (John Smith: €500 patient budget, €200 DEN-001, €140 POD-001)
    await client.query(
      `INSERT INTO budgets (
         patient_id, case_id, scope, allocated_amount, approved_amount,
         effective_from, approval_status, approved_by_user_id, approved_at, notes, created_by_user_id
       ) VALUES
         ($1, NULL, 'PATIENT', 500.00, 500.00, '2026-11-17', 'APPROVED', $4, '2026-11-17T09:30:00Z',
          'Initial patient overall treatment budget (Appendix E)', $5),
         ($1, $2,   'CASE',    200.00, 200.00, '2026-11-20', 'APPROVED', $4, '2026-11-20T12:00:00Z',
          'Approved Dentistry case budget (Appendix C)', $5),
         ($1, $3,   'CASE',    140.00, 140.00, '2026-11-22', 'APPROVED', $4, '2026-11-22T12:30:00Z',
          'Approved Podiatry case budget (Appendix D)', $5),
         ($6, NULL, 'PATIENT', 300.00, 300.00, '2026-11-18', 'APPROVED', $4, '2026-11-18T10:00:00Z',
          'Mary Jones care budget', $5)`,
      [pats['PAT-0001'], cases['DEN-001'], cases['POD-001'], users.finance, users.receptionist, pats['PAT-0002']]
    );

    // 13. Actual Costs (John Smith: DEN-001 €180, POD-001 €120; Mary Jones: POD-002 €165)
    await client.query(
      `INSERT INTO case_actual_costs (
         case_id, plan_id, service_date, description, actual_amount, variance_reason, is_eligible_for_remuneration, recorded_by_user_id
       ) VALUES
         ($1, $2, '2026-11-24', 'Dental exam, X-ray, and restorations on teeth 16 & 17', 180.00,
          'Both restorations completed efficiently in single visit (-€20.00 vs estimate).', TRUE, $3),
         ($4, $5, '2026-11-24', 'Biomechanical assessment and 2 physical therapy sessions', 120.00,
          'Patient responded well after two sessions instead of three (-€20.00 vs estimate).', TRUE, $6),
         ($7, $8, '2026-11-30', 'Callus debridement and reinforced custom orthotic insole', 165.00,
          'Reinforced dual-density insole required (+€15.00 vs estimate).', TRUE, $6)`,
      [
        cases['DEN-001'], denPlanRes.rows[0].plan_id, users['dr.brown'],
        cases['POD-001'], podPlanRes.rows[0].plan_id, users['dr.wilson'],
        cases['POD-002'], pod2PlanRes.rows[0].plan_id,
      ]
    );

    // 14. Invoices & Financial Transactions (John Smith: €300 invoiced, €250 paid, €50 outstanding)
    const invRes = await client.query(
      `INSERT INTO invoices (
         invoice_number, patient_id, case_id, total_amount, status, issued_date, due_date, notes, issued_by_user_id
       ) VALUES
         ('INV-2026-0001', $1, $2, 180.00, 'PAID',           '2026-11-24', '2026-12-24', 'Dentistry case DEN-001 final bill', $4),
         ('INV-2026-0002', $1, $3, 120.00, 'PARTIALLY_PAID', '2026-11-24', '2026-12-24', 'Podiatry case POD-001 final bill',  $4)
       RETURNING invoice_id, invoice_number`,
      [pats['PAT-0001'], cases['DEN-001'], cases['POD-001'], users.finance]
    );
    const inv1 = invRes.rows.find((r) => r.invoice_number === 'INV-2026-0001').invoice_id;
    const inv2 = invRes.rows.find((r) => r.invoice_number === 'INV-2026-0002').invoice_id;

    await client.query(
      `INSERT INTO financial_transactions (
         patient_id, case_id, invoice_id, transaction_type, amount, transaction_date,
         payment_method, status, reference_code, notes, created_by_user_id
       ) VALUES
         ($1, $2, $4, 'PAYMENT', 180.00, '2026-11-24T16:00:00Z', 'CARD',          'POSTED', 'TXN-JS-1001', 'Full settlement for DEN-001', $6),
         ($1, $3, $5, 'PAYMENT',  70.00, '2026-11-25T10:15:00Z', 'BANK_TRANSFER', 'POSTED', 'TXN-JS-1002', 'Partial payment for POD-001 (€50 remaining)', $6)`,
      [pats['PAT-0001'], cases['DEN-001'], cases['POD-001'], inv1, inv2, users.finance]
    );

    // 15. Case Financial Audits (AUD-001 & AUD-002)
    const audRes = await client.query(
      `INSERT INTO case_audits (
         audit_code, case_id, estimated_cost_snapshot, actual_cost_snapshot,
         audit_status, audited_by_user_id, audited_at, audit_notes
       ) VALUES
         ('AUD-001', $1, 200.00, 180.00, 'APPROVED', $3, '2026-11-25T09:00:00Z', 'Variance -€20 verified against single-visit restoration notes.'),
         ('AUD-002', $2, 140.00, 120.00, 'APPROVED', $3, '2026-11-25T09:15:00Z', 'Variance -€20 verified; 2 sessions delivered instead of 3.')
       RETURNING case_audit_id, audit_code`,
      [cases['DEN-001'], cases['POD-001'], users.finance]
    );
    const aud1 = audRes.rows.find((r) => r.audit_code === 'AUD-001').case_audit_id;
    const aud2 = audRes.rows.find((r) => r.audit_code === 'AUD-002').case_audit_id;

    // 16. Specialist Payments (Appendix F: €108 Dr. Brown, €72 Dr. Wilson)
    await client.query(
      `INSERT INTO specialist_payments (
         payment_code, specialist_id, case_id, case_audit_id, payment_rule_id,
         eligible_amount, calculation_basis, applied_rate, calculated_amount,
         status, calculated_by_user_id, calculated_at, approved_by_user_id, approved_at, notes
       ) VALUES
         ('PAY-001', $1, $3, $5, $7, 180.00, 'PERCENTAGE_OF_ACTUAL_COST', 60.00, 108.00,
          'APPROVED', $9, '2026-11-25T09:30:00Z', $9, '2026-11-25T09:35:00Z', '60% of €180.00 eligible actual cost (Appendix F)'),
         ('PAY-002', $2, $4, $6, $8, 120.00, 'PERCENTAGE_OF_ACTUAL_COST', 60.00, 72.00,
          'APPROVED', $9, '2026-11-25T09:32:00Z', $9, '2026-11-25T09:35:00Z', '60% of €120.00 eligible actual cost (Appendix F)')`,
      [
        drBrownId, drWilsonId,
        cases['DEN-001'], cases['POD-001'],
        aud1, aud2,
        dentalRuleId, podiatryRuleId,
        users.finance,
      ]
    );

    // 17. Advance business code sequences cleanly
    await client.query(`SELECT setval('seq_patient_code', 3, true)`);
    await client.query(`SELECT setval('seq_appointment_code', 1005, true)`);
    await client.query(`SELECT setval('seq_invoice_number', 2, true)`);
    await client.query(`SELECT setval('seq_audit_code', 2, true)`);
    await client.query(`SELECT setval('seq_payment_code', 2, true)`);

    // 18. Initial Seed Audit Trail Entry
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, new_value, reason)
       VALUES
         ($1, 'PATIENT', 'PAT-0001', 'CREATE', '{"patient_code":"PAT-0001","name":"John Smith"}'::jsonb, 'Initial seed data (Appendix A)'),
         ($2, 'CASE_AUDIT', 'AUD-001', 'APPROVE', '{"case":"DEN-001","variance":-20.00}'::jsonb, 'Seeded Appendix F audit'),
         ($2, 'SPECIALIST_PAYMENT', 'PAY-001', 'CALCULATE_PAYMENT', '{"specialist":"Dr. Michael Brown","amount":108.00}'::jsonb, 'Seeded Appendix F payout'),
         ($2, 'SPECIALIST_PAYMENT', 'PAY-002', 'CALCULATE_PAYMENT', '{"specialist":"Dr. Sarah Wilson","amount":72.00}'::jsonb, 'Seeded Appendix F payout')`,
      [users.receptionist, users.finance]
    );
  });

  console.log('[seed] Seeded John Smith scenario (PAT-0001, DEN-001, POD-001, €108 & €72 payments) and demo users.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDatabase()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}
