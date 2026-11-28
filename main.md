# SCHOLARITY – MASTER SYSTEM DEVELOPMENT PROMPT

## 1. Project Overview

Develop a system called *Scholarity*, a centralized digital community platform for Central Mindanao University (CMU).

Scholarity aims to provide students with a single platform where they can access university announcements, calendar updates, campus information, university culture and history, and student discussions.

The system should also encourage student engagement through features such as Anonymous Posting and Studebate, allowing students to express concerns, exchange perspectives, and participate in constructive discussions.

The primary goal is to create a centralized, user-friendly, secure, and accessible digital platform for the CMU community.

## 2. Main Objectives

The system must:

- Centralize university announcements and important information.
- Provide a calendar for university events and activities.
- Provide campus information, locations, history, and traditions.
- Allow students to communicate and interact with one another.
- Provide anonymous posting while protecting student identities.
- Introduce Studebate for structured discussions and exchange of opinions.
- Maintain a safe environment through account verification, reporting, and moderation.
- Support future participation from CMU alumni, student organizations, and college communities.

## 3. User Roles and Permissions

Implement a role-based access control system.

### A. Student
Students are the primary users of Scholarity.

They should be able to:
- Register and log in.
- Manage their profiles.
- View university announcements.
- Browse upcoming events.
- Explore campus information.
- Create community posts.
- Create anonymous posts.
- Comment and interact with other posts.
- Participate in Studebate discussions.
- Report inappropriate posts or comments.
- Receive notifications.

### B. Alumni
Alumni should be able to:
- Register and access the platform.
- Manage their profiles.
- Participate in community discussions.
- Share university experiences.
- Contribute knowledge and mentorship.
- Interact with other community members.

### C. Administrator
Administrators are responsible for managing the entire platform.

They should be able to:
- Manage user accounts.
- Manage user roles and permissions.
- Review account verification requests.
- Create, edit, publish, and archive announcements.
- Manage university events and calendar information.
- Manage campus information.
- Review reported posts and comments.
- Moderate inappropriate content.
- Suspend or restrict violating accounts.
- View moderation logs.
- Manage platform settings.

### D. College / Organization Representative
Authorized representatives should be able to:
- Submit announcements and activities.
- Manage their organization's information.
- Submit university-related events.
- View the status of submitted content.

Submissions intended for official publication should require appropriate authorization or administrator approval.

## 4. Main System Modules

### Module 1: Authentication and Account Management

Develop a secure authentication system that supports:
- User registration.
- Login and logout.
- Password recovery.
- Email verification.
- Student account verification.
- Alumni account verification.
- User profile management.
- Role-based permissions.

Ensure that users can only access functions permitted by their assigned roles.

### Module 2: Dashboard

Create a centralized dashboard that displays:
- Latest announcements.
- Upcoming events.
- Recent community posts.
- Featured discussions.
- Important university updates.
- Notifications.

The dashboard should provide convenient navigation to all major system modules.

### Module 3: Announcements

Create an announcement management module.

Requirements:
- Display published announcements.
- Organize announcements by category.
- Show announcement titles, descriptions, dates, and relevant images.
- Allow authorized administrators to create announcements.
- Support editing, publishing, and archiving.
- Display the publication date and publishing authority.

Clearly distinguish official university announcements from student-generated content.

### Module 4: Calendar and Events

Develop an event calendar for CMU.

Requirements:
- Display upcoming events.
- Show event titles, descriptions, dates, and locations.
- Allow authorized users to submit events.
- Allow administrators to review and approve submissions.
- Provide event details.
- Organize events by date and category.

### Module 5: Campus Information and Guide

Create a campus information module containing:
- Campus locations.
- Building information.
- University geography.
- Campus map.
- University history.
- Culture and traditions.

Provide a convenient way for students to explore campus locations and relevant university information.

### Module 6: Community Posts

Develop a general student community where users can:
- Create posts.
- Edit or delete their own posts according to permissions.
- Comment on posts.
- Interact with other users.
- View recent discussions.
- Report inappropriate content.

The community should encourage respectful and meaningful interactions.

### Module 7: Anonymous Posting

Develop an anonymous posting feature.

Requirements:
- Allow verified users to publish anonymous posts.
- Hide the author's identity from ordinary users.
- Allow other users to comment and interact.
- Provide reporting functionality.
- Allow authorized moderators to investigate reported content when necessary.
- Maintain appropriate internal records for moderation and accountability.

IMPORTANT:
Anonymous posting must protect the user's publicly visible identity. Never expose the author's account information through public interfaces, API responses, or frontend data.

### Module 8: Studebate

Develop Studebate as a dedicated discussion platform for exchanging opinions and perspectives.

Requirements:
- Display discussion topics.
- Allow users to participate in discussions.
- Allow users to submit arguments and responses.
- Organize discussions by topic.
- Support replies and interaction.
- Provide reporting functionality.
- Allow moderators to manage inappropriate discussions.

Studebate should encourage constructive discourse, critical thinking, and respectful communication.

Do not automatically treat Studebate as an ordinary social media feed. Maintain its identity as a discussion-focused module.

If additional mechanics such as voting, polls, or debate rounds are proposed, present them for approval before implementation.

### Module 9: Reporting and Moderation

Develop a moderation system to maintain a safe community.

Requirements:
- Allow users to report posts and comments.
- Record the reason for each report.
- Provide an administrator moderation dashboard.
- Display pending and reviewed reports.
- Allow moderators to review reported content.
- Allow authorized moderators to dismiss reports or take appropriate action.
- Support content removal and account restrictions.
- Record moderation activities and decisions.

Ensure that moderation actions are properly authorized and documented.

### Module 10: Notifications

Develop a notification system for:
- New announcements.
- Upcoming events.
- Community interactions.
- Comments and replies.
- Studebate activity.
- Moderation-related account notifications.

Provide notification status management, including read and unread notifications.

## 5. Suggested Database Structure

Design a normalized relational database.

Consider the following tables:

- users
- roles
- announcements
- events
- campus_locations
- university_information
- posts
- comments
- debates
- debate_replies
- reports
- moderation_logs
- notifications
- organizations
- organization_members

You may introduce additional tables when necessary.

Database requirements:
- Use appropriate primary and foreign keys.
- Establish proper table relationships.
- Apply suitable constraints.
- Avoid unnecessary duplicate information.
- Use appropriate timestamps.
- Implement proper indexes.
- Maintain data integrity.
- Protect sensitive account information.

For anonymous posts, maintain the internal author association securely while preventing public exposure of the author's identity.

Before implementing the database, present the proposed Entity Relationship Diagram (ERD) and explain the relationships.

## 6. Suggested Technology Stack

Recommend a suitable technology stack based on the project requirements.

Potential technologies include:

Frontend:
- React Native or Flutter for mobile applications.
- React.js for a web-based application.

Backend:
- Node.js.
- Express.js.

Database:
- MySQL or PostgreSQL.

Additional integrations:
- Google Maps API for campus navigation.
- Firebase Cloud Messaging for push notifications.
- Secure authentication and email verification services.

Do not automatically introduce every technology. Evaluate the project requirements and recommend the most appropriate combination.

If an existing project already has an established technology stack, preserve it unless a change is necessary and approved.

## 7. UI/UX Design Requirements

Create a modern, clean, accessible, and student-friendly interface.

Design principles:
- Simple and intuitive navigation.
- Consistent typography.
- Consistent colors and spacing.
- Responsive layouts.
- Mobile-first design where appropriate.
- Clear visual distinction between modules.
- Accessible buttons, forms, and navigation.
- Meaningful loading, success, error, and empty states.

The design should feel like a modern university community application rather than an ordinary administrative dashboard.

Maintain consistent branding throughout Scholarity.

## 8. Security and Privacy Requirements

Security and privacy must be considered throughout development.

Implement:
- Secure password hashing.
- Authentication and authorization.
- Role-based access control.
- Input validation and sanitization.
- Protection against SQL injection.
- Protection against cross-site scripting where applicable.
- Secure API endpoints.
- Proper session or token management.
- Rate limiting for sensitive operations.
- Protection of private user information.
- Secure anonymous posting.
- Moderation and audit logs.

Consider the Philippine Data Privacy Act of 2012 (RA 10173) and applicable National Privacy Commission requirements.

Collect only the personal information necessary for the system's operation.

## 9. Development Approach

Follow a structured development process.

### Phase 1: Planning and System Analysis
- Analyze the complete project requirements.
- Identify functional and non-functional requirements.
- Define system scope.
- Identify user roles and permissions.
- Prepare the Use Case Diagram.
- Prepare the ERD.
- Propose system architecture.
- Identify possible technical limitations.

### Phase 2: Core Development
- Authentication.
- User management.
- Dashboard.
- Announcements.
- Calendar.
- Campus information.

### Phase 3: Community Development
- Community posts.
- Anonymous posting.
- Comments and interactions.
- Studebate.

### Phase 4: Administration and Security
- Reporting.
- Content moderation.
- User restrictions.
- Audit logs.
- Privacy and security improvements.

### Phase 5: Testing and Finalization
- Functional testing.
- Integration testing.
- Security testing.
- Database validation.
- User interface testing.
- Bug fixing.
- Documentation.

## 10. Important Development Instructions

Follow these instructions throughout the project:

1. Analyze the existing project structure before making changes.
2. Do not immediately generate code without understanding the requirements.
3. Do not unnecessarily replace existing files or working implementations.
4. Maintain consistent naming conventions.
5. Follow a modular and maintainable architecture.
6. Avoid duplicating existing functionality.
7. Implement proper validation on both frontend and backend.
8. Ensure that user permissions are enforced on the backend, not just hidden in the interface.
9. Test every implemented feature.
10. Ensure that database relationships are consistent.
11. Do not use dummy functionality in place of required working features without clearly identifying it.
12. Do not claim that a feature is complete unless it has been implemented and verified.
13. Explain important architectural and technical decisions.
14. Identify missing requirements and ask for clarification instead of inventing business rules.
15. Keep the system scalable so additional colleges, organizations, and users can be accommodated in the future.

## 11. Initial Instruction

Before beginning implementation, thoroughly analyze this project and create a complete development plan.

Start by presenting:

1. System overview.
2. Functional requirements.
3. Non-functional requirements.
4. User roles and permissions.
5. System modules.
6. Use Case Diagram.
7. Entity Relationship Diagram.
8. Proposed database schema.
9. System architecture.
10. Recommended development sequence.

Identify ambiguities and ask for approval where necessary.

After the planning stage is approved, proceed with development module by module.

*Final Goal:*

Build Scholarity into a functional, secure, maintainable, and student-centered digital community platform that centralizes Central Mindanao University's information and strengthens communication, participation, and engagement among students, alumni, and university organizations.