-- 007_audit_templates.sql
-- Starter pitches now include the AI website audit: {{ai_audit_summary}} (a sentence or two)
-- and {{recommended_solutions}} (a bulleted list, so it sits between paragraphs).

UPDATE email_templates SET
    subject = 'Quick idea for {{business_name}}''s online presence',
    body_html = $tpl$<p>Hi {{business_name}} team,</p>
<p>I ran a quick audit of how {{business_name}} shows up online for customers in {{city}}. Here's what stood out:</p>
<p><em>{{ai_audit_summary}}</em></p>
<p>These are the specific upgrades Eden.xi can build for you:</p>
{{recommended_solutions}}
<p>Our websites start at $499 and are fast, mobile-friendly and built to turn visitors into calls. I put together a quick preview of what yours could look like:</p>
<p><a href="{{demo_link}}">See the {{business_name}} preview</a></p>
<p>Would you be open to a 15-minute call this week?</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
WHERE name = 'Starter Website ($499–$999)';

UPDATE email_templates SET
    subject = 'Capturing more leads for {{business_name}}',
    body_html = $tpl$<p>Hi {{business_name}} team,</p>
<p>Plenty of customers in {{city}} reach out after hours or while you're busy, and every question that goes unanswered is a lead that ends up with a competitor. We took a quick look at your website:</p>
<p><em>{{ai_audit_summary}}</em></p>
<p>Here's what we'd suggest to catch those missed inquiries:</p>
{{recommended_solutions}}
<p>Our AI assistants answer questions, capture contact details and book appointments 24/7. Setup starts at $399, and it's trained on your business.</p>
<p><a href="{{demo_link}}">See how it would work for {{business_name}}</a></p>
<p>Worth a quick 15-minute look?</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
WHERE name = 'AI Chatbot ($399–$750)';

UPDATE email_templates SET
    subject = 'Streamlining bookings & orders for {{business_name}}',
    body_html = $tpl$<p>Hi {{business_name}} team,</p>
<p>Customers in {{city}} increasingly expect to book or order online in a few taps, and the big apps take 15–30% of every sale. Our quick audit of your site found:</p>
<p><em>{{ai_audit_summary}}</em></p>
<p>Here's what we'd set up for you:</p>
{{recommended_solutions}}
<p>It all runs commission-free, directly on your own website, so you keep the full sale. Packages run $500–$1,200.</p>
<p><a href="{{demo_link}}">See what it could look like for {{business_name}}</a></p>
<p>Open to a short call to see if it's a fit?</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
WHERE name = 'Online Ordering / Booking ($500–$1,200)';

UPDATE email_templates SET
    subject = 'Following up — {{business_name}} x Eden.xi',
    body_html = $tpl$<p>Hi {{business_name}} team,</p>
<p>Thanks for taking my call earlier. As promised, here's a recap of the quick audit we ran on your online presence:</p>
<p><em>{{ai_audit_summary}}</em></p>
<p>The upgrades we talked about:</p>
{{recommended_solutions}}
<p>You can see the preview we put together for {{business_name}}, and book a time that suits you, here:</p>
<p><a href="{{demo_link}}">View your preview</a></p>
<p>Or just reply to this email with any questions.</p>
<p>Best,<br>The Eden.xi team</p>$tpl$
WHERE name = 'Cold Call Follow-Up';
