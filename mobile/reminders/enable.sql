select cron.schedule('learnscope-beta-goals','*/5 * * * *','select beta_push.enqueue(false)');
