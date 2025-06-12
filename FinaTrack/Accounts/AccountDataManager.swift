//
//  AccountDataManager.swift
//  FinaTrack
//
//  Created by Wyclef Tavasi on 17/06/2025.
//

import Foundation

 //This file manages all account-related data and gives shared access to the account across the application.
 //It follows a singleton design pattern, whereby it restricts a class to only one instance and provides a global access point to said instance.
class AccountDataManager {
    //Shared singleton instance that allows global access to the account data
    static let shared = AccountDataManager()
    
    //This prevents creation of additional instances
    private init() {}
    
    //Array that holds all sample account data in the specified format
    var accounts: [Account] = [
        Account(name: "M-Pesa", balance: 5000),
        Account(name: "Equity Bank", balance: 2800),
        Account(name: "KCB", balance: 20000),
        Account(name: "PayPal", balance: 1500)
    ]
 
    //Function created to allow funds to be deposited into specific account when selected on the home screen
    func deposit(to index: Int, amount: Double) {
        accounts[index].balance += amount
        accounts[index].transactions.append("Deposited: Kshs \(amount)")
    }

    //Function created to withdraw specified amount from the account
    func withdraw(from index: Int, amount: Double) {
        accounts[index].balance -= amount
        accounts[index].transactions.append("Withdrew: Kshs \(amount)")
    }

    //Function that deletes the account at the specified index
    func deleteAccount(at index: Int) {
        accounts.remove(at: index)
    }
}
