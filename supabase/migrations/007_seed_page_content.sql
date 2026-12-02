-- =============================================================================
-- Migration 007: Seed default page content settings
-- Adds placeholder content for the About, Privacy Policy, and Terms of
-- Service pages so they render immediately rather than returning 404.
-- Admins can update these values via the Settings panel to customise content.
-- =============================================================================

insert into settings (key, value_text, description) values
  (
    'about_page_content',
    '',
    'Optional HTML override for the About page body. Leave empty to use the built-in static content.'
  ),
  (
    'privacy_policy_content',
    '<h2>Privacy Policy</h2>
<p>This Privacy Policy explains how Boadel Mobile Wholesale ("we", "us", or "our") collects, uses, and protects information when you use our website and services.</p>
<h3>Information We Collect</h3>
<p>We collect information you provide directly, such as your name, business name, email address, phone number, and details of your wholesale enquiries.</p>
<h3>How We Use Your Information</h3>
<p>We use the information collected to process your wholesale enquiries, generate quotations, fulfil orders, and send transactional communications related to your requests.</p>
<h3>Data Retention</h3>
<p>We retain your information for as long as necessary to fulfil the purposes described in this policy, or as required by applicable law.</p>
<h3>Contact</h3>
<p>If you have questions about this policy, contact us at <a href="mailto:hello@boadel.com">hello@boadel.com</a>.</p>
<p><em>Last updated: January 2025. This is placeholder content — please replace with your verified legal text.</em></p>',
    'HTML content for the Privacy Policy page. Managed via the Settings panel.'
  ),
  (
    'terms_of_service_content',
    '<h2>Terms of Service</h2>
<p>These Terms of Service govern your use of the Boadel Mobile Wholesale website and services. By submitting an enquiry or placing an order you agree to these terms.</p>
<h3>Wholesale Only</h3>
<p>Boadel Mobile Wholesale operates exclusively as a business-to-business (B2B) supplier. Services are available to registered businesses only.</p>
<h3>Quotations and Orders</h3>
<p>All quotations are subject to stock availability at the time of confirmation. Prices are quoted in Nigerian Naira (NGN) and are valid for the period stated on the quotation document.</p>
<h3>Payments</h3>
<p>Payment terms are as stated on each individual quotation. Goods remain the property of Boadel Mobile Wholesale until payment is received in full.</p>
<h3>Limitation of Liability</h3>
<p>To the maximum extent permitted by law, Boadel Mobile Wholesale shall not be liable for any indirect, incidental, or consequential losses arising from the use of our services.</p>
<h3>Contact</h3>
<p>For any questions about these terms, contact us at <a href="mailto:hello@boadel.com">hello@boadel.com</a>.</p>
<p><em>Last updated: January 2025. This is placeholder content — please replace with your verified legal text.</em></p>',
    'HTML content for the Terms of Service page. Managed via the Settings panel.'
  )
on conflict (key) do nothing;
