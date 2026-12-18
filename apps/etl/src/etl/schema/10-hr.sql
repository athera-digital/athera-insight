-- Phase 4.6 HR: headcount, joiners and leavers (Odoo hr, Odoo 20 hr.version). Data minimisation: no employee names
-- or other personal fields, only ids, company, department, job, active and the join/leave dates.
-- Tenants without the Odoo app keep these tables empty (the ETL jobs are skipped).

-- One row per employee (archived ones included). department_id / job_id = 0: not set. date_joined = Odoo's
-- seniority date (first_contract_date), else the record's creation day; date_left = last departure date of the
-- current employment (NULL while employed).
CREATE TABLE IF NOT EXISTS insight.fact_hr_employee
(
    tenant         LowCardinality(String),
    company_id     UInt32,
    employee_id    UInt32,
    department_id  UInt32,
    job_id         UInt32,
    active         UInt8,
    date_joined    Date,
    date_left      Nullable(Date),
    write_date     DateTime64(6, 'UTC'),
    is_deleted     UInt8 DEFAULT 0,
    _loaded_at     DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, employee_id);

CREATE TABLE IF NOT EXISTS insight.dim_hr_department
(
    tenant         LowCardinality(String),
    department_id  UInt32,
    company_id     UInt32,
    name           String,
    write_date     DateTime64(6, 'UTC'),
    is_deleted     UInt8 DEFAULT 0,
    _loaded_at     DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, department_id);

CREATE TABLE IF NOT EXISTS insight.dim_hr_job
(
    tenant         LowCardinality(String),
    job_id         UInt32,
    company_id     UInt32,
    name           String,
    write_date     DateTime64(6, 'UTC'),
    is_deleted     UInt8 DEFAULT 0,
    _loaded_at     DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, job_id);

-- Employees with department and job names. employed = in Odoo's Employees list now (active); an archived employee
-- without a departure (e.g. a duplicate) counts neither as employed nor as a leaver.
CREATE OR REPLACE VIEW insight.v_hr_employee AS
SELECT
    e.tenant AS tenant, e.company_id AS company_id, e.employee_id AS employee_id,
    e.department_id AS department_id, if(e.department_id = 0, '', ifNull(d.name, '')) AS department,
    e.job_id AS job_id, if(e.job_id = 0, '', ifNull(j.name, '')) AS job,
    e.active AS employed, e.date_joined AS date_joined, e.date_left AS date_left
FROM (SELECT * FROM insight.fact_hr_employee FINAL WHERE is_deleted = 0) AS e
LEFT JOIN (SELECT tenant, department_id, name FROM insight.dim_hr_department FINAL WHERE is_deleted = 0) AS d
    ON d.tenant = e.tenant AND d.department_id = e.department_id
LEFT JOIN (SELECT tenant, job_id, name FROM insight.dim_hr_job FINAL WHERE is_deleted = 0) AS j
    ON j.tenant = e.tenant AND j.job_id = e.job_id
WHERE e.active = 1 OR e.date_left IS NOT NULL;
