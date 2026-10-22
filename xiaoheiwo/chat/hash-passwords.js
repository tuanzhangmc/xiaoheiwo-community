const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const usersDataFile = path.join(__dirname, 'data', 'users.json');

function hashPassword(password) {
    const salt = 'luoxiaohei_chat_salt_2026';
    const hash = crypto.createHash('sha256').update(salt + password).digest('hex');
    return hash;
}

try {
    const data = fs.readFileSync(usersDataFile, 'utf8');
    const users = JSON.parse(data);
    
    const userCredentials = [];
    
    users.forEach(user => {
        const originalPassword = user.password;
        const hashedPassword = hashPassword(user.password);
        
        userCredentials.push({
            username: user.username,
            nickname: user.nickname,
            originalPassword: originalPassword,
            hashedPassword: hashedPassword
        });
        
        user.password = hashedPassword;
        user.passwordHashed = true;
    });
    
    fs.writeFileSync(usersDataFile, JSON.stringify(users, null, 2));
    
    const credentialsFile = path.join(__dirname, 'data', 'user-credentials.json');
    fs.writeFileSync(credentialsFile, JSON.stringify(userCredentials, null, 2));
    
    console.log('密码哈希化完成！');
    console.log('已更新用户数据文件');
    console.log(`共处理 ${users.length} 个用户`);
    console.log('\n用户凭据已导出至: data/user-credentials.json');
    
    console.log('\n用户凭据列表:');
    userCredentials.forEach(cred => {
        console.log(`  用户名: ${cred.username} | 昵称: ${cred.nickname} | 原始密码: ${cred.originalPassword}`);
    });
    
} catch (err) {
    console.error('处理失败:', err.message);
}

