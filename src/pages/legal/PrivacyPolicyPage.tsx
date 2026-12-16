import React from 'react';
import { LegalPageLayout } from './LegalPageLayout';
import { useApp } from '../../context/AppContext';

interface PrivacyPolicyPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({ onNavigate }) => {
  const { supportEmail, businessAddress } = useApp();

  return (
    <LegalPageLayout
      title="Privacy Policy"
      subtitle="Effective Date: December 2026 — Compliant with the Information Technology Act, 2000 & Digital Personal Data Protection (DPDP) Act, 2023 (India)"
      activePath="/privacy-policy"
      onNavigate={onNavigate}
    >
      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          1. Overview &amp; Data Fiduciary
        </h2>
        <p style={{ margin: 0 }}>
          This Privacy Policy explains how <strong>Flopshow</strong> (operated as a Sole Proprietorship in{' '}
          <strong>{businessAddress || 'Rohtak, Haryana, India'}</strong>) collects, uses, stores, and protects your
          personal information when you access our website, mobile web app, or Android application.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          2. Information We Collect
        </h2>
        <ul style={{ margin: 0, paddingLeft: '20px' }}>
          <li>
            <strong>Account Information:</strong> Name, email address, and/or mobile phone number provided during account
            registration or sign-in.
          </li>
          <li>
            <strong>Usage &amp; Streaming Preferences:</strong> Watchlist items, playback progress, and device/browser
            session metadata required to deliver and resume content reliably.
          </li>
          <li>
            <strong>Transaction Records:</strong> Subscription tier, Watch Pass details, order IDs, payment status, and
            timestamps for billing verification and support.
          </li>
        </ul>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          3. Payment Processing (Razorpay &amp; PCI-DSS Security)
        </h2>
        <p style={{ margin: 0 }}>
          All online payments on Flopshow are processed securely via PCI-DSS compliant third-party payment gateways
          including <strong>Razorpay</strong>. <strong>Flopshow does not collect, process, or store raw debit/credit
          card numbers, CVV codes, net-banking passwords, or UPI PIN credentials</strong> on its servers. Payment
          credentials are entered directly on the gateway&apos;s encrypted checkout interface.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          4. Cookies, Local Storage &amp; Analytics
        </h2>
        <p style={{ margin: 0 }}>
          We use essential cookies and browser local storage solely to maintain authenticated sessions, remember theme
          and playback preferences, and ensure fast, reliable streaming performance. We do not sell your personal data
          to third-party data brokers or advertisers.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          5. Data Security &amp; Retention
        </h2>
        <p style={{ margin: 0 }}>
          We implement industry-standard HTTPS/TLS encryption in transit, hashed password storage, and strict access
          controls to safeguard user data. Personal data is retained only as long as necessary to provide active
          services or satisfy applicable Indian legal and accounting obligations.
        </p>
      </section>

      <section>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          6. Your Rights &amp; Grievance Contact
        </h2>
        <p style={{ margin: 0 }}>
          You may request access to, correction of, or deletion of your personal account data at any time by writing to
          our Grievance &amp; Support Desk at{' '}
          <a
            href={`mailto:${supportEmail || 'support@flopshow.tv'}`}
            style={{ color: '#F5A623', fontWeight: 600, textDecoration: 'none' }}
          >
            {supportEmail || 'support@flopshow.tv'}
          </a>
          .
        </p>
      </section>
    </LegalPageLayout>
  );
};
