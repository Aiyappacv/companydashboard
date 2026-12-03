"""headcount source fields

Revision ID: 0002_headcount_source_fields
Revises: 0001_initial
Create Date: 2026-12-03 00:00:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002_headcount_source_fields"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Extend employment_type enum
    op.execute("ALTER TYPE employment_type ADD VALUE IF NOT EXISTS 'OTHER'")
    # Make existing columns nullable where needed
    op.alter_column('employees', 'designation_id', existing_type=sa.SmallInteger(), nullable=True)
    op.alter_column('employees', 'location_id', existing_type=sa.SmallInteger(), nullable=True)
    op.alter_column('employees', 'employment_type', existing_type=postgresql.ENUM('FTE','CONTRACT','OTHER', name='employment_type'), nullable=True)
    op.alter_column('employees', 'joined_on', existing_type=sa.Date(), nullable=True)
    op.alter_column('employees', 'employee_code', existing_type=sa.String(length=16), type_=sa.String(length=32), existing_nullable=False)
    op.alter_column('employees', 'full_name', existing_type=sa.String(length=120), type_=sa.String(length=255), existing_nullable=False)
    # Add source fields
    for col in [
        sa.Column('source_sno', sa.Integer(), nullable=True),
        sa.Column('source_employee_id', sa.String(length=64), nullable=True),
        sa.Column('manager_name', sa.String(length=255), nullable=True),
        sa.Column('lob', sa.String(length=120), nullable=True),
        sa.Column('employment_category', sa.String(length=64), nullable=True),
        sa.Column('official_email', sa.String(length=255), nullable=True),
        sa.Column('location_name', sa.String(length=120), nullable=True),
        sa.Column('normalized_location', sa.String(length=120), nullable=True),
        sa.Column('source_status', sa.String(length=120), nullable=True),
        sa.Column('notice_status', sa.String(length=64), nullable=True),
        sa.Column('first_lwd', sa.Date(), nullable=True),
        sa.Column('second_lwd', sa.Date(), nullable=True),
        sa.Column('third_lwd', sa.Date(), nullable=True),
        sa.Column('first_lwd_raw', sa.String(length=120), nullable=True),
        sa.Column('second_lwd_raw', sa.String(length=120), nullable=True),
        sa.Column('third_lwd_raw', sa.String(length=120), nullable=True),
        sa.Column('ops_sheet_status', sa.String(length=64), nullable=True),
        sa.Column('comments', sa.Text(), nullable=True),
        sa.Column('ops_comments', sa.Text(), nullable=True),
        sa.Column('source_row_number', sa.Integer(), nullable=True),
        sa.Column('import_batch_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('needs_review', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('review_reason', sa.Text(), nullable=True),
    ]:
        op.add_column('employees', col)
    op.create_index('ix_employees_official_email', 'employees', ['official_email'], unique=False)
    op.create_index('ix_employees_source_employee_id', 'employees', ['source_employee_id'], unique=False)
    op.create_index('ix_employees_employment_category', 'employees', ['employment_category'], unique=False)


def downgrade() -> None:
    for idx in ['ix_employees_employment_category', 'ix_employees_source_employee_id', 'ix_employees_official_email']:
        op.drop_index(idx, table_name='employees')
    for col in ['review_reason','needs_review','import_batch_id','source_row_number','ops_comments','comments','ops_sheet_status','third_lwd_raw','second_lwd_raw','first_lwd_raw','third_lwd','second_lwd','first_lwd','notice_status','source_status','normalized_location','location_name','official_email','employment_category','lob','manager_name','source_employee_id','source_sno']:
        op.drop_column('employees', col)
